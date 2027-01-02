/**
 * The commands generated from the operation table (rows 8–16 of the
 * lc4m-15.31 test matrix): each runs exactly what `apply` runs for the same
 * single mutation (US-1, INV-2, D135), prints `apply`'s lines without its
 * summary or `<operation>: done` (D145), prints only the `--json` envelope
 * with `--json`, rejects with the flag in place of `apply`'s mutation path
 * and writes nothing (INV-1, P3), honours `--output`, and decodes every
 * value kind losslessly (US-1 encoding, D156, Edge cases).
 *
 * The program runs in process through `buildProgram`.  Each case runs on
 * its own copies of one model: one copy gets the command, another `apply`
 * with the case's mutation; files are compared byte for byte.  Expected
 * sides are `apply`'s run on the same input (the spec's contract: the
 * command equals `apply`), the library method's own value for `--json`,
 * and for the printed lines `apply`'s format from before this change
 * (INV-6), written out per case.
 */
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { AstUtils, type AstNode } from 'langium';
import { describe, expect, it } from 'vitest';
import { buildProgram } from '../../src/cli/program.js';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import { C4Parser } from '../../src/parser/parser.js';
import { LikeC4Workspace } from '../../src/index.js';
import type { DeploymentRelationshipSelector, MetadataInput, MetadataMap, ViewFlowAddress, ViewFlowPartSpec, ViewFlowSpec, ViewFlowTitlePatch, ViewStepAddress, ViewStepPatch } from '../../src/index.js';
import type { ViewAuthoredFlowPartSpec, ViewAuthoredFlowSpec, ViewChainSpec } from '../../src/index.js';
import { MutationsFileError, parseMutationsFile, type Mutation } from '../../src/mutations-file.js';
import { expectDeploymentRelatedRefusal, runDeploymentWrite } from '../helpers/deployment-cli.js';
import { buildLikeC4Model, computedViews, expectValidLikeC4, parsedGlobals, plainText } from '../helpers/likec4-model.js';

const SLOW = { timeout: 300_000 };
const FIXTURES = resolve(import.meta.dirname, '..', 'fixtures');

// ---------------------------------------------------------------------------
// Models
// ---------------------------------------------------------------------------

/** Model A of row 1: `nav` refers to `base` (15:18); `flow` opens with a parallel block. */
const MODEL_A = [
  'specification {',
  '  element system',
  '}',
  'model {',
  '  app = system',
  '  other = system',
  '  app -> other',
  '}',
  'views {',
  '  view base {',
  '    include app, other',
  '  }',
  '  view nav {',
  '    include app with {',
  '      navigateTo base',
  '    }',
  '  }',
  '  dynamic view flow {',
  '    parallel {',
  '      app -> other',
  '    }',
  '    app -> other',
  '  }',
  '}',
  '',
].join('\n');

/** Model B of row 1: model A without `nav`. */
const MODEL_B = MODEL_A.replace('  view nav {\n    include app with {\n      navigateTo base\n    }\n  }\n', '');
const PALETTE = 'specification {\n  tag live { color red }\n  color accent #abcdef\n  tag plain\n}\n';

const HANDLER_PREFIX = `specification { element system }
model {
  app = system
  other = system
`;
const HANDLER_PRIMARY = `}
views {
  dynamic view flow {
    try {
      app -> other
    }
    // Keep before catch
`;
const HANDLER_SUFFIX = `    // Keep before finally
    finally {
      other -> app
    }
  }
}
`;

const FLOW_ROOT = "    app -> db 'Original'\n";
const FLOW_OPT = "    opt 'Choice' { app -> db }\n";
const FLOW_ALT = "    alt {\n      when 'Existing' { db -> ext }\n      else { }\n    }\n";
const FLOW_TRY = "    try 'Primary' { app -> db }\n";
const FLOW_CATCH = "    catch 'Handle' { ext -> app }\n";
const FLOW_FINALLY = "    // before cleanup\n    finally 'Close' { db -> app }\n";
const FLOW_BODY = FLOW_ROOT + FLOW_OPT + FLOW_ALT + FLOW_TRY + FLOW_FINALLY;
const FLOW_LOOSE = "    when 'Loose' { app -> ext }\n";
const FLOW_NESTED = "    opt {\n      alt {\n        when { app -> ext }\n        else { }\n      }\n    }\n";
const MIXED_FLOW = '    par { opt { parallel { app -> db } } }\n';
const MIXED_FLOW_MODEL = `specification { element system }
model {
  app = system
  db = system
  ext = system
}
views {
  dynamic view flow {
${MIXED_FLOW}    app -> ext
  }
}
`;
const flowModel = (body: string) => [
  'specification { element system }',
  'model { app = system { api = system } db = system ext = system }',
  'views {',
  '  view board { include * }',
  '  dynamic view flow {',
  body + '  }',
  '}',
  '',
].join('\n');
const CHAIN_LINE = "    app -> db 'Start' -> ext 'Keep'\n";
const CHAIN_CYCLE = '    a -> b -> c -> b -> a\n';
const cycleModel = (body: string) => flowModel(body).replace('db = system ext = system', 'db = system ext = system a = system b = system c = system x = system');
const MOVE_BRANCH_ONE = "      when 'One' { app -> db }\n";
const MOVE_BRANCH_TWO = "      when 'Two' { db -> ext }\n";
const MOVE_TARGET = "      when 'Target' { ext -> app }\n";
const alternative = (...branches: string[]) => '    alt {\n' + branches.join('') + '    }\n';
const MOVE_CLEANUP = alternative(MOVE_BRANCH_ONE) + alternative(MOVE_BRANCH_TWO) + alternative(MOVE_TARGET);

/** The models of the cases, by name: a fixture directory, or files given here. */
const transportFile = 'consumer/model.c4';
const transportModel = 'specification { element service }\nmodel { consumerRoot = service }\n';
const transportImport = "import providerRoot from 'provider'\n";
const transportIcon = 'likec4lib {\n  icons {\n    tech:parity-mark\n  }\n}\n';
const transportConfigs = {
  'consumer/likec4.config.json': '{name:"consumer"}',
  'provider/likec4.config.json': '{name:"provider"}',
  'replacement/likec4.config.json': '{name:"replacement"}',
};
const transportProviders = {
  ...transportConfigs,
  'provider/model.c4': 'specification { element service }\nmodel { providerRoot = service }\n',
  'replacement/model.c4': 'specification { element service }\nmodel { providerRoot = service }\n',
};
const transportProjects = [
  { root: 'consumer', config: { name: 'consumer' }, members: ['consumer/model.c4'] },
  { root: 'provider', config: { name: 'provider' }, members: ['provider/model.c4'] },
  { root: 'replacement', config: { name: 'replacement' }, members: ['replacement/model.c4'] },
];
const authoredElementOne = '  extend app {\n    #first\n  }\n';
const authoredElementTwo = '  extend app {\n    #second\n  }\n';
const authoredRelationOne = "  extend app -> other 'calls' {\n    #first\n  }\n";
const authoredRelationTwo = "  extend app -> other 'calls' {\n    #second\n  }\n";
const authoredDeploymentTwo = '  extend prod {\n    #second\n  }\n';
/** Two occurrences of one metadata key (lc4m-15.79). */
const occurrenceSource = "specification {\n  element system\n}\nmodel {\n  app = system {\n    metadata {\n      owner 'a'\n      owner 'b'\n    }\n  }\n}\n";
const occurrenceWritten = occurrenceSource.replace("owner 'b'", "owner 'c'");
/** The declaration of `app` in the written text: from its name to its closing brace. */
const occurrenceApp = { offset: occurrenceWritten.indexOf('app = system'), end: occurrenceWritten.indexOf('\n  }\n}\n') + 4 };
const occurrenceOwner = { element: 'app' };
const occurrenceEdit = { action: 'set', block: 1, key: 'owner', occurrence: 2, value: 'c' } as const;
const dslSources = (files: Record<string, string>) => Object.fromEntries(Object.entries(files).filter(([file]) => file.endsWith('.c4')));

const MODELS = {
  metadataOccurrence: { 'model.c4': occurrenceSource },
  authoredExtends: {
    'model.c4': 'specification { element system deploymentNode node tag first tag second tag updated }\n' +
      "model { app = system other = system app -> other 'calls' }\ndeployment { prod = node }\n",
    'ext.c4': 'model {\n' + authoredElementOne + authoredElementTwo + authoredRelationOne + authoredRelationTwo +
      '}\ndeployment {\n  extend prod {\n    #first\n  }\n' + authoredDeploymentTwo + '}\n',
  },
  transport: { ...transportProviders, [transportFile]: transportModel },
  transportImport: { ...transportProviders, [transportFile]: transportImport + transportModel },
  transportIcon: { ...transportProviders, [transportFile]: transportIcon + transportModel },
  zones: 'deployment-zones',
  flows: 'views-flows',
  structuredFlow: { 'model.c4': flowModel(FLOW_BODY) },
  structuredBoth: { 'model.c4': flowModel(FLOW_ROOT + FLOW_OPT + FLOW_ALT + FLOW_TRY + FLOW_CATCH) },
  structuredLoose: { 'model.c4': flowModel(FLOW_LOOSE + FLOW_ALT + FLOW_ROOT) },
  structuredStranded: { 'model.c4': flowModel(FLOW_NESTED + FLOW_ROOT) },
  structuredSuppressed: { 'model.c4': flowModel(FLOW_ROOT + '    try { } finally { db -> ext }\n' + "    ext -> app 'Healthy'\n") },
  structuredInvalid: { 'model.c4': flowModel('    when { app -> ext\n      app -> api }\n' + FLOW_ALT + FLOW_ROOT) },
  structuredUnknownColor: { 'model.c4': flowModel('    when { app -> ext { color nocolor } }\n' + FLOW_ALT + FLOW_ROOT) },
  structuredBackwardChain: { 'model.c4': flowModel('    when { app <- db -> ext }\n' + FLOW_ALT + FLOW_ROOT) },
  structuredDuplicate: { 'model.c4': flowModel(FLOW_BODY), 'duplicate.c4': 'views { dynamic view flow { app -> db } }\n' },
  chainWrite: { 'model.c4': flowModel(CHAIN_LINE + FLOW_ROOT) },
  chainCycle: { 'model.c4': cycleModel(CHAIN_CYCLE) },
  chainReturn: { 'model.c4': cycleModel('    a -> b -> a\n') },
  movedBranches: { 'model.c4': flowModel(MOVE_CLEANUP) },
  mixedFlowLedger: { 'model.c4': MIXED_FLOW_MODEL },
  handlerCascade: {
    'model.c4': HANDLER_PREFIX + '  removed = system\n' + HANDLER_PRIMARY +
      '    catch {\n      removed -> other\n    }\n' + HANDLER_SUFFIX,
  },
  minimal: 'minimal',
  /** A kind and a tag nothing uses; elements no instance deploys */
  spec: {
    'model.c4':
      'specification {\n  element system\n  element unused\n  tag core\n  tag old\n}\n' +
      'model {\n  app = system {\n    #core\n    api = system\n  }\n  other = system\n}\n',
  },
  /** `a -> b` next to `a <-> b` */
  bidi: { 'model.c4': 'specification {\n  element system\n}\nmodel {\n  a = system\n  b = system\n  a -> b\n  a <-> b\n}\n' },
  /** Two `extend prod` blocks in one file */
  twice: {
    'model.c4':
      'specification {\n  element system\n  deploymentNode node\n  tag first\n  tag second\n}\n' +
      'model {\n  app = system\n}\ndeployment {\n  prod = node\n}\n',
    'ext.c4': 'deployment {\n  extend prod {\n    #first\n  }\n  extend prod {\n    #second\n  }\n}\n',
  },
  modelA: { 'model.c4': MODEL_A },
  modelB: { 'model.c4': MODEL_B },
  declarationUpdates: { 'model.c4': `specification {
  element service
  element storage { summary 'Storage default' }
  deploymentNode vm
  deploymentNode rack
}
model {
  app = service 'App' 'Own summary' 'TS' { description 'Old description' }
}
deployment {
  prod = vm {
    unit = instanceOf app { summary 'Instance summary' }
  }
}
` },
  declarationStageFailure: { 'model.c4':
    "specification { element service }\nmodel { app = service 'App' }\nviews { view broken of app.missing { include * } }\n",
  },
  contract: { 'model.c4': `specification {
  element service
  relationship calls { line dashed multiple true notation 'Old notation' }
  deploymentNode vm
}
model {
  app = service
  db = service
  app -> db 'requests'
}
deployment {
  prod = vm {
    worker = vm { unit = instanceOf app }
  }
  standby = vm { metadata { owner 'old owner' } }
  prod -> standby 'deploys'
}
global {
  style hot db { color red }
  styleGroup groupStyles { style db { color red } }
}
views {
  style app { color blue }
  view board {
    include *
    style app { color green }
    global style hot
    global style groupStyles
  }
  dynamic view flow { app -> db 'requests' }
}
` },
  palette: { 'palette.c4': PALETTE, 'neighbour.c4': '// Leave this file untouched.\n' },
  paletteReferences: {
    'palette.c4': PALETTE.replace('color red', 'color accent').replace('tag plain', 'tag plain { color accent }'),
  },
  palettePlacement: {
    'a-default.c4': 'specification { tag defaultTag }\n',
    'z-palette.c4': PALETTE,
  },
  kindTitleConflict: {
    'model.c4': 'specification { element service relationship calls tag tracked }\nmodel { a = service b = service a -[calls]-> b }\n',
    'extend.c4': 'model { extend a -[calls]-> b { #tracked } }\n',
  },
  commentedDeployment: { 'model.c4': `specification { deploymentNode vm }
deployment {
  prod = vm
  standby = vm
  prod -> standby {
    /* Deployment title comment.
  \u00a0*/ title 'Before'  // Keep this comment too.
  }
}
` },
  /** A view with a style rule, a `rank same` and a global predicate (lc4m-15.32.1 row 25) */
  rules: {
    'model.c4':
      'specification {\n  element e\n}\nmodel {\n  cloud = e {\n    api = e\n    db = e\n  }\n}\n' +
      'global {\n  predicateGroup pg {\n    include cloud\n  }\n  dynamicPredicateGroup dg {\n    include cloud\n  }\n}\n' +
      "views {\n  view v of cloud {\n    order 1\n    include *, cloud.*\n    style cloud.api {\n      color red\n      notation 'API'\n    }\n" +
      '    rank same { cloud.api, cloud.db }\n    global predicate pg\n  }\n}\n',
  },
  styles: 'styles-flows',
  /** A view whose only rule is a group */
  grouped: {
    'model.c4':
      'specification {\n  element e\n}\nmodel {\n  cloud = e {\n    api = e\n    db = e\n  }\n}\n' +
      'views {\n  view v of cloud {\n    group {\n      include cloud.api\n    }\n  }\n}\n',
  },
  /** A view in the `Ops` block, a block without folder and a `Team` block (lc4m-15.32.1 row 34) */
  folders: {
    'model.c4':
      'specification {\n  element e\n}\nmodel {\n  app = e\n}\n' +
      "views {\n  view base {\n    include *\n  }\n}\nviews 'Ops' {\n  view moved {\n    include app\n  }\n}\nviews 'Team' {\n}\n",
  },
  /** A views block with a shared style and a global style (lc4m-15.32.1 row 36) */
  blocks: {
    'model.c4':
      'specification {\n  element e\n}\nmodel {\n  app = e {\n    api = e\n  }\n}\nglobal {\n  style hot app {\n    color red\n  }\n}\n' +
      'views {\n  style app {\n    color green\n  }\n  global style hot\n  view v {\n    include *\n  }\n}\n',
  },
  /** A predicate group, a style group and a global style, referenced by a view (lc4m-15.32.1 row 40) */
  groups: {
    'model.c4':
      'specification {\n  element e\n}\nmodel {\n  app = e {\n    api = e\n    db = e\n  }\n}\n' +
      'global {\n  predicateGroup pg {\n    include app.api\n    include app.db\n  }\n  styleGroup sg {\n    style app {\n      color red\n    }\n  }\n  style hot app.api {\n    color amber\n  }\n}\n' +
      'views {\n  view v {\n    global predicate pg\n    global style sg\n    global style hot\n  }\n}\n',
  },
  /** Predicate rules with two items in a view, a predicate group and a dynamic predicate group (lc4m-64 row 31) */
  items: {
    'model.c4':
      'specification {\n  element e\n}\nmodel {\n  cloud = e {\n    api = e\n    db = e\n  }\n}\n' +
      'global {\n  predicateGroup pg {\n    include cloud.api, cloud.db\n  }\n  dynamicPredicateGroup dg {\n    include cloud.api, cloud.db\n  }\n}\n' +
      'views {\n  view v of cloud {\n    include cloud.api, cloud.db\n  }\n}\n',
  },
  /** Two-target lists in a view style rule, a views-block shared style, a global style and a style group (lc4m-64 row 43) */
  targets: {
    'model.c4':
      'specification {\n  element e\n}\nmodel {\n  cloud = e {\n    api = e\n    db = e\n  }\n}\n' +
      'global {\n  style gs cloud.api, cloud.db {\n    color red\n  }\n  styleGroup sg {\n    style cloud {\n      color red\n    }\n    style cloud.api, cloud.db {\n      color green\n    }\n  }\n}\n' +
      'views {\n  style cloud.api, cloud.db {\n    color amber\n  }\n  view v of cloud {\n    include *\n    style cloud.api, cloud.db {\n      color blue\n    }\n  }\n}\n',
  },
} as const satisfies Record<string, string | Record<string, string>>;

type Model = keyof typeof MODELS;
const transportModels: readonly Model[] = ['transport', 'transportImport', 'transportIcon'];

/** Every file under `dir`, by path relative to `dir`. */
function readTree(dir: string): Record<string, string> {
  const files: Record<string, string> = {};
  const walk = (current: string): void => {
    for (const entry of readdirSync(current).sort()) {
      const path = join(current, entry);
      if (statSync(path).isDirectory()) walk(path);
      else files[relative(dir, path).split('\\').join('/')] = readFileSync(path, 'utf-8');
    }
  };
  walk(dir);
  return files;
}

/** The files of a model. */
function modelFiles(model: Model): Record<string, string> {
  const source = MODELS[model];
  return typeof source === 'string' ? readTree(join(FIXTURES, source)) : { ...source };
}

/** A new temporary directory holding a copy of `model`. */
function workspace(model: Model): string {
  const dir = mkdtempSync(join(tmpdir(), 'likec4-mutator-operation-commands-'));
  const source = MODELS[model];
  if (typeof source === 'string') {
    cpSync(join(FIXTURES, source), dir, { recursive: true });
  } else {
    for (const [name, text] of Object.entries(source)) {
      mkdirSync(join(dir, name, '..'), { recursive: true });
      writeFileSync(join(dir, name), text, 'utf-8');
    }
  }
  return dir;
}

// ---------------------------------------------------------------------------
// Running
// ---------------------------------------------------------------------------

interface Run {
  code: number;
  stdout: string;
  stderr: string;
}

/** Run the program on `args`. */
async function run(args: readonly string[]): Promise<Run> {
  let stdout = '';
  let stderr = '';
  const program = buildProgram({
    stdout: { write: (s: string) => (stdout += s) },
    stderr: { write: (s: string) => (stderr += s) },
  });
  const code = await program.run(args);
  return { code, stdout, stderr };
}

/** A command run on a fresh copy of `model`, and the files after it. */
async function runCommand(model: Model, args: readonly string[]): Promise<Run & { files: Record<string, string> }> {
  const dir = workspace(model);
  const [command, ...flags] = args;
  const result = await run([command, '--dir', dir, ...flags]);
  return { ...result, files: readTree(dir) };
}

/** `apply` with the single `mutation` (or the list of them) on a fresh copy of `model`, in place, and the files after it. */
async function runApply(model: Model, mutation: object | readonly object[]): Promise<Run & { files: Record<string, string> }> {
  const dir = workspace(model);
  const mutations = join(mkdtempSync(join(tmpdir(), 'likec4-mutator-operation-mutations-')), 'mutations.json');
  writeFileSync(mutations, JSON.stringify({ mutations: Array.isArray(mutation) ? mutation : [mutation] }), 'utf-8');
  const project = transportModels.includes(model) ? ['--project', 'consumer'] : [];
  const result = await run(['apply', '--dir', dir, '--mutations', mutations, '--in-place', ...project]);
  return { ...result, files: readTree(dir) };
}

const SUMMARY = 'Applied 1 mutation(s) successfully';

describe('Declaration spelling through standalone and batch creation', SLOW, () => {
  const logical = {
    flags: ['add-element', '--id', 'created', '--kind', 'service'],
    create: { op: 'addElement', id: 'created', kind: 'service' },
    update: { op: 'updateElement', fqn: 'created', title: 'Addressed' },
    legacy: 'created = service', alternate: 'service created',
  };
  const deployment = {
    flags: ['add-deployment-node', '--name', 'created', '--kind', 'vm'],
    create: { op: 'addDeploymentNode', name: 'created', kind: 'vm' },
    update: { op: 'updateDeploymentNode', id: 'created', title: 'Addressed' },
    legacy: 'created = vm', alternate: 'vm created',
  };
  it.each([logical, deployment].flatMap(route => [undefined, 'name-first', 'kind-first'].map(form => ({
    route, form, operation: route.create.op, header: form === 'kind-first' ? route.alternate : route.legacy,
  }))))('$operation emits $header and a later batch operation uses its existing identity', async ({ route, form, header }) => {
    const flag = form === undefined ? [] : ['--declaration-form', form];
    const standalone = await runCommand('contract', [...route.flags, ...flag]);
    const batch = await runApply('contract', [{ ...route.create, declarationForm: form }, route.update]);
    expect([standalone.code, standalone.stderr, batch.code, batch.stderr]).toEqual([0, '', 0, '']);
    expect(standalone.files['model.c4']).toContain('  ' + header + '\n');
    expect(batch.files['model.c4']).toContain('  ' + header + " 'Addressed'\n");
    const native = await buildLikeC4Model(batch.files);
    expect(native.errors).toEqual([]);
    expect(route === logical ? native.elements.created : native.deployments.elements.created)
      .toMatchObject({ title: 'Addressed' });
  });

  it.each([logical, deployment])('rejects invalid declaration spelling for $create.op before writing', async route => {
    const invalid = { ...route.create, declarationForm: 'mixed' };
    const parse = () => parseMutationsFile({ mutations: [invalid] });
    expect(parse).toThrow(MutationsFileError);
    expect(parse).toThrow(expect.objectContaining({
      path: 'mutations[0].declarationForm',
      detail: expect.stringContaining("'name-first', 'kind-first'"),
    }));
    const standalone = await runCommand('contract', [...route.flags, '--declaration-form', 'mixed']);
    const batch = await runApply('contract', invalid);
    expect([standalone.code, standalone.stdout, batch.code, batch.stdout]).toEqual([1, '', 1, '']);
    expect(standalone.stderr).toContain('--declaration-form:');
    expect(batch.stderr).toContain('mutations[0].declarationForm:');
    expect(standalone.files).toEqual(modelFiles('contract'));
    expect(batch.files).toEqual(modelFiles('contract'));
  });
});

describe('Declaration updates through standalone and batch commands', SLOW, () => {
  it.each([
    { summary: '', flags: ['--summary', ''] },
    { summary: { txt: '' }, flags: ['--summary-text', '{"txt":""}'] },
  ])('R5 attributes an empty inline summary to placement before resolving a missing target', async ({ summary, flags }) => {
    const mutation = { op: 'updateElement', fqn: 'missing', summary, textPlacement: { summary: 'inline' } };
    expect(() => parseMutationsFile({ mutations: [mutation] }))
      .toThrow(expect.objectContaining({ path: 'mutations[0].textPlacement.summary' }));
    const [standalone, batch] = await Promise.all([
      runCommand('declarationUpdates', ['update-element', '--fqn', 'missing', ...flags, '--text-placement', '{"summary":"inline"}']),
      runApply('declarationUpdates', mutation),
    ]);
    expect([standalone.code, standalone.stdout, batch.code, batch.stdout]).toEqual([1, '', 1, '']);
    expect(standalone.stderr).toContain('--text-placement.summary:');
    expect(batch.stderr).toContain('mutations[0].textPlacement.summary:');
    expect(standalone.files).toEqual(modelFiles('declarationUpdates'));
    expect(batch.files).toEqual(modelFiles('declarationUpdates'));
  });

  const operations: Array<{
    mutation: Mutation; args: string[]; output: string; authored: string[]; removed: string[]; result: unknown;
  }> = [
    {
      mutation: { op: 'addElement', id: 'fresh', kind: 'service', title: { txt: 'Fresh' }, summary: 'Short',
        textPlacement: { summary: 'inline' } },
      args: ['add-element', '--id', 'fresh', '--kind', 'service', '--title-text', '{"txt":"Fresh"}',
        '--summary', 'Short', '--text-placement', '{"summary":"inline"}'],
      output: "Created element 'fresh'\n", authored: ["fresh = service 'Fresh' 'Short'"], removed: [], result: 'fresh',
    },
    {
      mutation: { op: 'updateElement', fqn: 'app', kind: 'storage', declarationForm: 'kind-first',
        textPlacement: { summary: 'remove-inline' }, description: null },
      args: ['update-element', '--fqn', 'app', '--kind', 'storage', '--declaration-form', 'kind-first',
        '--text-placement', '{"summary":"remove-inline"}', '--unset-description'],
      output: "Element 'app' updated successfully\n", authored: ["storage app 'App'", "technology 'TS'"],
      removed: ['Own summary', 'Old description'], result: { changedFiles: ['model.c4'] },
    },
    {
      mutation: { op: 'updateDeploymentNode', id: 'prod', declarationForm: 'kind-first' },
      args: ['update-deployment-node', '--id', 'prod', '--declaration-form', 'kind-first'],
      output: 'updateDeploymentNode: done\n', authored: ['vm prod {'], removed: ['prod = vm'], result: { changedFiles: ['model.c4'] },
    },
    {
      mutation: { op: 'updateDeploymentInstance', id: 'prod.unit', summary: null, description: { txt: 'New description' } },
      args: ['update-deployment-instance', '--id', 'prod.unit', '--unset-summary', '--description-text', '{"txt":"New description"}'],
      output: 'updateDeploymentInstance: done\n', authored: ['unit = instanceOf app', "description 'New description'"],
      removed: ['Instance summary'], result: { changedFiles: ['model.c4'] },
    },
  ];

  it.each(operations)('C01 $mutation.op preserves the success envelope and produces the expected authored values', async ({
    mutation, args, output, authored, removed, result,
  }) => {
    const [standalone, json, batch] = await Promise.all([
      runCommand('declarationUpdates', args), runCommand('declarationUpdates', [...args, '--json']), runApply('declarationUpdates', mutation),
    ]);
    expect([standalone.code, standalone.stderr, json.code, json.stderr, batch.code, batch.stderr]).toEqual([0, '', 0, '', 0, '']);
    expect(standalone.stdout).toBe(output);
    expect(JSON.parse(json.stdout)).toEqual({ operation: mutation.op, result });
    expect(batch.stdout).toContain(SUMMARY);
    expect(json.files).toEqual(standalone.files);
    expect(batch.files).toEqual(standalone.files);
    const after = batch.files['model.c4']!;
    for (const fragment of authored) expect(after).toContain(fragment);
    for (const fragment of removed) expect(after).not.toContain(fragment);
    const native = await buildLikeC4Model(batch.files);
    expect(native.errors).toEqual([]);
    if (mutation.op === 'addElement') expect(plainText(native.elements.fresh?.summary)).toBe('Short');
    if (mutation.op === 'updateElement') expect(plainText(native.elements.app?.summary)).toBe('Storage default');
    if (mutation.op === 'updateDeploymentNode') expect(native.deployments.elements.prod?.kind).toBe('vm');
    if (mutation.op === 'updateDeploymentInstance') {
      expect(native.deployments.elements['prod.unit']?.summary).toBeUndefined();
      expect(plainText(native.deployments.elements['prod.unit']?.description)).toBe('New description');
    }
  });

  it('C01 preserves current spelling on updates that omit the new options', async () => {
    const add = await runApply('declarationUpdates', [
      { op: 'updateDeploymentNode', id: 'prod', declarationForm: 'kind-first' },
      { op: 'updateDeploymentNode', id: 'prod', title: 'Host' },
      { op: 'updateElement', fqn: 'app', declarationForm: 'kind-first' },
      { op: 'updateElement', fqn: 'app', technology: 'Legacy set' },
    ]);
    expect([add.code, add.stderr]).toEqual([0, '']);
    expect(add.files['model.c4']).toContain("vm prod 'Host'");
    expect(add.files['model.c4']).toContain("service app 'App' 'Own summary' 'Legacy set'");
  });

  it('TC-008 writes a new deployment kind and ordinary property through both command paths', async () => {
    const [standalone, batch] = await Promise.all([
      runCommand('declarationUpdates', ['update-deployment-node', '--id', 'prod', '--kind', 'rack', '--title', 'Rack host', '--json']),
      runApply('declarationUpdates', { op: 'updateDeploymentNode', id: 'prod', kind: 'rack', title: 'Rack host' }),
    ]);
    expect([standalone.code, standalone.stderr, batch.code, batch.stderr]).toEqual([0, '', 0, '']);
    expect(JSON.parse(standalone.stdout)).toEqual({ operation: 'updateDeploymentNode', result: { changedFiles: ['model.c4'] } });
    expect(batch.stdout).toContain(SUMMARY);
    for (const { files } of [standalone, batch]) {
      expect(files['model.c4']).toContain("  prod = rack 'Rack host' {\n    unit = instanceOf app");
      expect(files['model.c4']).not.toContain('prod = vm');
    }
    expect(standalone.files).toEqual(batch.files);
  });

  it.each([
    { args: ['update-element', '--fqn', 'app', '--kind', 'absentKind'], field: '--kind:' },
    { args: ['update-element', '--fqn', 'app', '--declaration-form', 'mixed'], field: '--declaration-form:' },
    { args: ['update-deployment-node', '--id', 'prod', '--summary', 'new', '--unset-summary'], field: '--unset-summary' },
    { args: ['update-deployment-instance', '--id', 'prod.unit', '--summary-text', '{"txt":"new"}', '--unset-summary'], field: '--unset-summary' },
    { args: ['update-element', '--fqn', 'app', '--text-placement', '{"summary":"left"}'], field: '--text-placement.summary:' },
    { args: ['update-deployment-node', '--id', 'prod', '--kind', 'absentKind'], field: '--kind:' },
    { args: ['update-deployment-instance', '--id', 'prod.unit', '--declaration-form', 'kind-first'], field: '--declaration-form' },
    { args: ['update-deployment-instance', '--id', 'prod.unit', '--element', 'app'], field: '--element' },
    { args: ['update-deployment-node', '--id', 'prod', '--text-placement', '{"title":"inline"}'], field: '--text-placement' },
  ])('C02 reports $field on the standalone command and preserves sources', async ({ args, field }) => {
    const result = await runCommand('declarationUpdates', args);
    expect([result.code, result.stdout]).toEqual([1, '']);
    expect(result.stderr).toContain(field);
    expect(result.files).toEqual(modelFiles('declarationUpdates'));
  });

  it('C02 keeps the placement field on a staged refusal and leaves separate output untouched', async () => {
    const root = mkdtempSync(join(tmpdir(), 'likec4-declaration-staging-'));
    const input = join(root, 'input');
    const output = join(root, 'output');
    const files = modelFiles('declarationStageFailure');
    try {
      mkdirSync(input);
      mkdirSync(output);
      writeFileSync(join(input, 'model.c4'), files['model.c4']!, 'utf-8');
      writeFileSync(join(output, 'keep.txt'), 'sentinel', 'utf-8');
      const args = ['update-element', '--fqn', 'app', '--summary', 'Valid', '--text-placement', '{"summary":"inline"}'];
      const result = await run([...args, '--dir', input, '--output', output]);
      expect([result.code, result.stdout]).toEqual([1, '']);
      expect(result.stderr).toContain('--text-placement.summary:');
      expect(readTree(input)).toEqual(files);
      expect(readTree(output)).toEqual({ 'keep.txt': 'sentinel' });
      writeFileSync(join(input, 'model.c4'), files['model.c4']!.split('\nviews')[0]!, 'utf-8');
      const control = await run([...args, '--dir', input, '--output', output]);
      expect([control.code, control.stderr]).toEqual([0, '']);
      expect(readTree(output)['model.c4']).toContain("app = service 'App' 'Valid'");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('C03 decodes new patch shapes and legacy omission without changing their values', () => {
    const accepted = [
      { op: 'addElement', id: 'fresh', kind: 'service', title: { txt: 'T' }, textPlacement: { title: 'body' } },
      { op: 'updateElement', fqn: 'app', kind: 'storage', summary: null, textPlacement: { technology: 'remove-inline' } },
      { op: 'updateDeploymentNode', id: 'prod', declarationForm: 'kind-first' },
      { op: 'updateDeploymentNode', id: 'prod', kind: 'vm' },
      { op: 'updateDeploymentNode', id: 'prod', description: null },
      { op: 'updateDeploymentNode', id: 'prod', technology: null },
      { op: 'updateDeploymentNode', id: 'prod', metadata: { team: 'ops' } },
      { op: 'updateDeploymentInstance', id: 'prod.unit', summary: null },
      { op: 'updateElement', fqn: 'app' },
      { op: 'addDeploymentInstance', node: 'prod', element: 'app' },
      { op: 'addDeploymentInstance', node: 'prod', element: 'app.child', extend: { file: 'ext.c4', occurrence: 2 } },
      {
        op: 'removeRelationshipExtend', source: 'app', target: 'other', file: 'ext.c4',
        position: { file: 'model.c4', line: 1, column: 1 },
      },
    ];
    expect(parseMutationsFile({ mutations: structuredClone(accepted) }).mutations).toEqual(accepted);
  });

  it('TC-009 rejects a well-formed undeclared deployment kind during apply', async () => {
    const mutation = { op: 'updateDeploymentNode', id: 'prod', kind: 'absentKind' } as const;
    expect(parseMutationsFile({ mutations: [mutation] }).mutations).toEqual([mutation]);
    const result = await runApply('declarationUpdates', mutation);
    expect([result.code, result.stdout]).toEqual([1, '']);
    expect(result.stderr).toContain('mutations[0].kind:');
    expect(result.files).toEqual(modelFiles('declarationUpdates'));
  });

  it('TC-009 renders the physical duplicate-kind location through both CLI paths', async () => {
    const file = 'app/first.c4';
    const files = {
      'app/model.c4': 'specification { deploymentNode vm }\ndeployment { prod = vm }\n',
      [file]: 'specification {\n  deploymentNode rack\n}\n',
      'app/second.c4': 'specification { deploymentNode rack }\n',
    };
    await expectDeploymentRelatedRefusal(files,
      { command: 'update-deployment-node', flags: ['--id', 'prod', '--kind', 'rack'] },
      { op: 'updateDeploymentNode', id: 'prod', kind: 'rack' },
      mutator => mutator.updateDeploymentNode('prod', { kind: 'rack' }),
      { field: 'kind', file, text: 'rack', construct: 'kind-declaration' });
  });

  it('TC-009 reports a read-only tag contribution and refuses the complete write through both CLI paths', async () => {
    const root = mkdtempSync(join(tmpdir(), 'likec4-deployment-kind-'));
    const input = join(root, 'input');
    const output = join(root, 'output');
    const mutations = join(root, 'mutations.json');
    const files = {
      'app/likec4.config.json': '{"name":"app","include":{"paths":["../shared"]}}',
      'app/model.c4': 'specification { deploymentNode vm deploymentNode rack tag ops }\ndeployment { prod = vm other = vm }\n',
      'shared/ext.c4': 'deployment { extend prod { #ops } }\n',
    };
    try {
      for (const [file, content] of Object.entries(files)) {
        mkdirSync(join(input, file, '..'), { recursive: true });
        writeFileSync(join(input, file), content, 'utf-8');
      }
      mkdirSync(output);
      writeFileSync(join(output, 'keep.txt'), 'sentinel', 'utf-8');
      const selection = ['--dir', input, '--project', 'app', '--output', output];
      const standalone = await run(['update-deployment-node', ...selection, '--id', 'prod', '--kind', 'rack', '--tags', '[]']);
      expect([standalone.code, standalone.stdout]).toEqual([1, '']);
      expect(standalone.stderr).toContain('--file:');
      expect(readTree(input)).toEqual(files);
      expect(readTree(output)).toEqual({ 'keep.txt': 'sentinel' });

      writeFileSync(mutations, JSON.stringify({ mutations: [
        { op: 'updateDeploymentNode', id: 'other', title: 'Would change' },
        { op: 'updateDeploymentNode', id: 'prod', kind: 'rack', tags: [] },
      ] }), 'utf-8');
      const batch = await run(['apply', ...selection, '--mutations', mutations]);
      expect([batch.code, batch.stdout]).toEqual([1, '']);
      expect(batch.stderr).toContain('mutations[1].file:');
      expect(readTree(input)).toEqual(files);
      expect(readTree(output)).toEqual({ 'keep.txt': 'sentinel' });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it.each([
    {
      mutation: { op: 'addElement', id: 'fresh', kind: 'service', textPlacement: { summary: 'body' } },
      path: 'textPlacement.summary',
    },
    {
      mutation: { op: 'addElement', id: 'fresh', kind: 'service', title: 'Fresh', summary: '', textPlacement: { summary: 'inline' } },
      path: 'textPlacement.summary',
    },
    {
      mutation: { op: 'addElement', id: 'fresh', kind: 'service', title: { md: '**Fresh**' }, textPlacement: { title: 'inline' } },
      path: 'textPlacement.title',
    },
    { mutation: { op: 'updateElement', fqn: 'app', kind: 'bad.kind' }, path: 'kind' },
    { mutation: { op: 'updateElement', fqn: 'app', declarationForm: 'mixed' }, path: 'declarationForm' },
    ...['title', 'summary', 'description', 'technology'].map(path => ({
      mutation: { op: 'updateElement', fqn: 'app', tags: ['ops'], [path]: false },
      path,
    })),
    { mutation: { op: 'updateDeploymentNode', id: 'prod', kind: 'bad.kind' }, path: 'kind' },
    { mutation: { op: 'updateDeploymentNode', id: 'prod', kind: false }, path: 'kind' },
    { mutation: { op: 'updateDeploymentNode', id: 'prod', declarationForm: 'mixed' }, path: 'declarationForm' },
    ...['summary', 'description', 'technology'].map(path => ({
      mutation: { op: 'updateDeploymentNode', id: 'prod', tags: ['ops'], [path]: false },
      path,
    })),
    { mutation: { op: 'updateDeploymentInstance', id: 'prod.unit', declarationForm: 'kind-first' }, path: 'declarationForm' },
    { mutation: { op: 'updateDeploymentInstance', id: 'prod.unit', kind: 'vm' }, path: 'kind' },
    { mutation: { op: 'updateDeploymentInstance', id: 'prod.unit', element: 'app' }, path: 'element' },
    { mutation: { op: 'updateDeploymentNode', id: 'prod', textPlacement: {} }, path: 'textPlacement' },
    { mutation: { op: 'updateElement', fqn: 'app', textPlacement: { description: 'body' } }, path: 'textPlacement.description' },
    { mutation: { op: 'updateElement', fqn: 'app', textPlacement: [] }, path: 'textPlacement' },
    { mutation: { op: 'updateElement', fqn: 'app', summary: null, textPlacement: { summary: 'inline' } }, path: 'textPlacement.summary' },
    { mutation: { op: 'updateElement', fqn: 'app', summary: 'S', textPlacement: { summary: 'remove-inline' } }, path: 'textPlacement.summary' },
    { mutation: { op: 'addElement', id: 'fresh', kind: 'service', summary: 'S', textPlacement: { summary: 'remove-inline' } }, path: 'textPlacement.summary' },
    { mutation: { op: 'addElement', id: 'fresh', kind: 'service', description: null }, path: 'description' },
    { mutation: { op: 'updateDeploymentNode', id: 'prod', title: false }, path: 'title' },
    {
      mutation: { op: 'addElement', id: 'fresh', kind: 'service', parent: 'app', extend: { file: 'ext.c4', occurrence: 0 } },
      path: 'extend.occurrence',
    },
    { mutation: { op: 'moveElement', fqn: 'app..bad', parent: 'other', extend: { file: 'ext.c4' } }, path: 'fqn' },
    {
      mutation: { op: 'moveElement', fqn: 'app.child', parent: 'other', file: 'model.c4', extend: { file: 'ext.c4' } },
      path: 'file',
    },
    { mutation: { op: 'addRelationship', source: 'app..bad', target: 'other' }, path: 'source' },
    { mutation: { op: 'addRelationship', source: 'app', target: 'other..bad' }, path: 'target' },
    { mutation: { op: 'addRelationship', source: 'app..bad', target: 'other', extend: { file: 'ext.c4' } }, path: 'source' },
    { mutation: { op: 'addRelationship', source: 'app', target: 'other..bad', extend: { file: 'ext.c4' } }, path: 'target' },
    { mutation: { op: 'addRelationship', source: 'app', target: 'other', file: 'model.c4', extend: { file: 'ext.c4' } }, path: 'file' },
    { mutation: { op: 'addRelationship', source: 'app', target: 'other', placement: 'top', extend: { file: 'ext.c4' } }, path: 'placement' },
    { mutation: { op: 'removeElementExtend', fqn: 'app..bad', file: 'ext.c4' }, path: 'fqn' },
    { mutation: { op: 'removeElementExtend', fqn: 'app', file: 'ext.c4', occurrence: 0 }, path: 'occurrence' },
    ...[42, ''].map(file => ({ mutation: { op: 'removeElementExtend', fqn: 'app', file }, path: 'file' })),
    { mutation: { op: 'updateElementExtend', fqn: 'app', file: 'ext.c4', tags: 'ops' }, path: 'tags' },
    { mutation: { op: 'updateRelationshipExtend', source: 'app', target: 'other', file: 'ext.c4', tags: 'ops' }, path: 'tags' },
    {
      mutation: {
        op: 'removeRelationshipExtend', source: 'app', target: 'other', file: 'ext.c4',
        position: { file: 'model.c4', line: 0, column: 1 },
      },
      path: 'position.line',
    },
    {
      mutation: {
        op: 'updateRelationshipExtend', source: 'app', target: 'other', file: 'ext.c4', tags: ['ops'],
        position: { file: 'model.c4', line: 1, column: 0 },
      },
      path: 'position.column',
    },
    ...[
      { position: null, path: 'position' },
      { position: 42, path: 'position' },
      { position: { file: 'model.c4', line: 1, column: 1, colum: 1 }, path: 'position.colum' },
      { position: { file: 42, line: 1, column: 1 }, path: 'position.file' },
      { position: { file: '', line: 1, column: 1 }, path: 'position.file' },
      { position: { file: 'model.c4', line: 1.5, column: 1 }, path: 'position.line' },
    ].map(({ position, path }) => ({
      mutation: { op: 'removeRelationshipExtend', source: 'app', target: 'other', file: 'ext.c4', position },
      path,
    })),
    { mutation: { op: 'addDeploymentNode', name: 'worker', kind: 'zone', extend: { file: 'ext.c4' } }, path: 'parent' },
    { mutation: { op: 'addDeploymentNode', name: 'worker', kind: 'zone', parent: 'prod..bad', extend: { file: 'ext.c4' } }, path: 'parent' },
    {
      mutation: { op: 'addDeploymentInstance', node: 'prod', element: 'app', extend: { file: 'ext.c4', occurrence: 0 } },
      path: 'extend.occurrence',
    },
    { mutation: { op: 'addDeploymentInstance', node: 'prod..bad', element: 'app', extend: { file: 'ext.c4' } }, path: 'node' },
    { mutation: { op: 'addDeploymentInstance', node: 'prod', element: 'app..bad', extend: { file: 'ext.c4' } }, path: 'element' },
    { mutation: { op: 'addDeploymentInstance', node: 'prod', element: 'app..bad' }, path: 'element' },
    {
      mutation: { op: 'addDeploymentRelationship', source: { id: 'prod' }, target: { id: 'sink' }, extend: { file: 'ext.c4' } },
      path: 'extend.node',
    },
    {
      mutation: { op: 'addDeploymentRelationship', source: { id: 'prod' }, target: { id: 'sink' }, extend: { node: 'prod..bad', file: 'ext.c4' } },
      path: 'extend.node',
    },
    { mutation: { op: 'updateDeploymentExtend', node: 'prod..bad', file: 'ext.c4', tags: ['ops'] }, path: 'node' },
    { mutation: { op: 'updateDeploymentExtend', node: 'prod', file: 'ext.c4', occurrence: 0, tags: ['ops'] }, path: 'occurrence' },
    { mutation: { op: 'updateDeploymentExtend', node: 'prod', file: 'ext.c4', tags: 'ops' }, path: 'tags' },
  ])('C03 reports invalid $mutation.op batch fields at $path', ({ mutation, path }) => {
    const input = { mutations: [{ op: 'updateElement', fqn: 'app' }, mutation] };
    const parse = () => parseMutationsFile(input);
    expect(parse).toThrow(MutationsFileError);
    expect(parse).toThrow(expect.objectContaining({ path: `mutations[1].${path}` }));
  });

  it('C03 requires an actual patch on deployment instance updates', () => {
    expect(() => parseMutationsFile({ mutations: [{ op: 'updateDeploymentInstance', id: 'prod.unit' }] }))
      .toThrow(expect.objectContaining({ name: MutationsFileError.name, path: 'mutations[0]' }));
  });
});

describe('A03 deployment relationship address preflight', () => {
  const file = 'd.c4';
  const files = { [file]: `specification { deploymentNode vm }
deployment {
  vm a
  vm b
  a -> b { description 'first' }
  a -> b { description 'second' }
}\n` };
  const endpoints = { source: { id: 'a' }, target: { id: 'b' } };
  const patch = { description: 'changed' };
  const valid = { op: 'updateDeploymentRelationship', ...endpoints, ...patch, address: { file, occurrence: 2 } };

  it.each([
    ['null', null, 'address'], ['scalar', 42, 'address'], ['array', [], 'address'],
    ['extra key', { file, occurrence: 2, extra: true }, 'address.extra'],
    ['non-string file', { file: 17, occurrence: 2 }, 'address.file'], ['empty file', { file: '', occurrence: 2 }, 'address.file'],
    ['string occurrence', { file, occurrence: '2' }, 'address.occurrence'], ['fractional occurrence', { file, occurrence: 1.5 }, 'address.occurrence'],
    ['unsafe occurrence', { file, occurrence: Number.MAX_SAFE_INTEGER + 1 }, 'address.occurrence'], ['zero occurrence', { file, occurrence: 0 }, 'address.occurrence'],
  ] as const)('rejects a malformed %s address for update and remove', async (_shape, address, field) => {
    const model = LikeC4Mutator.fromFiles(files);
    const before = model.listDeploymentRelationships();
    const selector = { ...endpoints, address: address as DeploymentRelationshipSelector['address'] };
    for (const [mutation, write] of [
      [{ ...valid, address }, () => model.updateDeploymentRelationship(selector, patch)],
      [{ op: 'removeDeploymentRelationship', ...endpoints, address }, () => model.removeDeploymentRelationship(selector)],
    ] as const) {
      expect(write).toThrow(expect.objectContaining({ name: InvalidWriteError.name, field }));
      expect(model.serialize()).toEqual(files);
      expect(model.listDeploymentRelationships()).toEqual(before);
      const input = { mutations: [valid, mutation] };
      expect(() => parseMutationsFile(input)).toThrow(expect.objectContaining({ name: MutationsFileError.name, path: `mutations[1].${field}` }));
      const denied = await runDeploymentWrite(files, { ...input, output: 'existing' });
      expect([denied.code, denied.stdout]).toEqual([1, '']);
      expect(denied.stderr).toContain(`mutations[1].${field}:`);
      expect(denied.files).toEqual(files);
      expect(denied.output).toEqual({ 'sentinel.txt': 'keep' });
    }
  });

  it('accepts a valid address for update and remove and applies both to the selected occurrence', async () => {
    const removal = { op: 'removeDeploymentRelationship', ...endpoints, address: valid.address };
    const input = { mutations: [valid, removal] };
    expect(parseMutationsFile(input).mutations).toStrictEqual(input.mutations);
    const changed = await runDeploymentWrite(files, { mutations: [valid] });
    expect(changed.code, changed.stderr).toBe(0);
    expect(changed.files[file]).toBe(files[file].replace("description 'second'", "description 'changed'"));
    const removed = await runDeploymentWrite(files, input);
    expect(removed.code, removed.stderr).toBe(0);
    expect(removed.files[file]).toBe(files[file].replace("  a -> b { description 'second' }\n", ''));
  });
});

/** `apply`'s stdout lines for one mutation, without the summary line. */
function applyLines(stdout: string): string[] {
  const lines = stdout.split('\n');
  expect(lines.slice(-2), 'apply ends with its summary line').toEqual([SUMMARY, '']);
  return lines.slice(0, -2);
}

/**
 * `apply`'s rejection line with `--<flag>` in place of the mutation path
 * `mutations[0].<field>`; for a rejection of the whole operation
 * (`field` null) the detail alone.
 */
function translated(applyStderr: string, field: string | null, flag: string | null): string {
  if (field === null) {
    expect(applyStderr.startsWith('Error: mutations[0]: '), applyStderr).toBe(true);
    return `Error: ${applyStderr.slice('Error: mutations[0]: '.length)}`;
  }
  const prefix = `Error: mutations[0].${field}`;
  expect(applyStderr.startsWith(prefix), applyStderr).toBe(true);
  expect(/^[.[:]/.test(applyStderr.slice(prefix.length)), applyStderr).toBe(true);
  return `Error: --${flag}${applyStderr.slice(prefix.length)}`;
}

/**
 * The command `args` ends as `apply` with `mutation` does on `model`: when
 * `apply` succeeds, exit 0 and the same files, which pass the LikeC4 check;
 * when it rejects, exit 1, nothing on stdout, the files unchanged and
 * `apply`'s line with the flag (`rejectedAt`: the field and its flag).
 */
async function expectSameAsApply(
  model: Model,
  args: readonly string[],
  mutation: object,
  rejectedAt: { field: string | null; flag: string | null } = { field: null, flag: null },
): Promise<{ command: Run & { files: Record<string, string> }; apply: Run & { files: Record<string, string> } }> {
  const apply = await runApply(model, mutation);
  const command = await runCommand(model, args);
  if (apply.code === 0) {
    expect(command.stderr).toBe('');
    expect(command.code).toBe(0);
    expect(command.files).toEqual(apply.files);
    await expectValidLikeC4(command.files);
  } else {
    expect(apply.code).toBe(1);
    expect(command.code).toBe(1);
    expect(command.stdout).toBe('');
    expect(command.files).toEqual(modelFiles(model));
    expect(command.stderr).toBe(translated(apply.stderr, rejectedAt.field, rejectedAt.flag));
  }
  return { command, apply };
}

// ---------------------------------------------------------------------------
// The case table: one or more successful cases per generated command
// ---------------------------------------------------------------------------

interface Case {
  model: Model;
  /** The command and its field flags (`--dir` is added) */
  args: string[];
  /** The same fields as an `apply` mutation */
  mutation: { op: Mutation['op'] } & Record<string, unknown>;
  /** The library call of the operation with the same arguments */
  call: (m: LikeC4Mutator) => unknown;
  /**
   * The lines `apply` prints for the operation, in its format from before
   * lc4m-15.31 (INV-6), filled in from the model by hand; absent where
   * `apply` prints none, and the command prints `<operation>: done`
   */
  output?: string[];
  /** Independent source and result expectations. */
  expected?: { file: string; edit: (source: string) => string; result?: object | null; view?: string; steps?: object[] };
}

const authoredAddress = { file: 'ext.c4', occurrence: 2 };
const authoredElement = { fqn: 'app', ...authoredAddress };
const authoredRelation = { source: 'app', target: 'other', matchTitle: 'calls', ...authoredAddress };
const authoredDeployment = { node: 'prod', ...authoredAddress };
const authoredFlags = ['--file', 'ext.c4', '--occurrence', '2'];
const authoredPatch = { tags: ['updated'] };
const authoredChange = (body: string, replacement: string) => ({
  file: 'ext.c4', edit: (source: string) => source.replace(body, replacement), result: { changedFiles: ['ext.c4'] },
});

/** The expected edit of an item command on the `items` model: `body` replaced in `model.c4`. */
const itemChange = (body: string, replacement: string) => ({
  file: 'model.c4', edit: (source: string) => source.replace(body, replacement), result: { changedFiles: ['model.c4'] },
});

const LINKS = [{ url: 'https://example.com/docs', label: 'Docs' }];
const LINKS_JSON = '[{"url":"https://example.com/docs","label":"Docs"}]';
const WEB = { id: 'prod.eu.vm2.web' };
const API = { id: 'prod.eu.vm1.api' };
const API2 = { id: 'prod.eu.vm1.api2' };
const DB = { id: 'prod.eu.vm1.db' };
const VM1 = { id: 'prod.eu.vm1' };
const VM2 = { id: 'prod.eu.vm2' };
const RS = { file: 'model.c4', line: 25, column: 3 };
const RS_JSON = '{"file":"model.c4","line":25,"column":3}';
const BLOCK = { file: 'model.c4', index: 0 };
const BLOCK_JSON = '{"file":"model.c4","index":0}';

const peer = { source: 'ext', target: 'app' };
const authoredFlow: ViewFlowSpec = { keyword: 'loop', title: 'Retry', statements: [{ keyword: 'opt', statements: [peer] }] };
const insertedBranch: ViewFlowPartSpec = { keyword: 'if', title: 'Second', statements: [peer] };
const insertedCatch: ViewFlowPartSpec = { keyword: 'catch', statements: [peer] };
const insertedFinally: ViewFlowPartSpec = { keyword: 'finally', title: 'Finish', statements: [peer] };
const optAddress = { path: [1], text: FLOW_OPT.trim() };
const branchAddress = { path: [2, 0], text: "when 'Existing' { db -> ext }" };
const catchAddress = { path: [3, 1], text: FLOW_CATCH.trim() };
const finallyAddress = { path: [3, 1], text: "finally 'Close' { db -> app }" };
const select = (name: string, value: unknown) => [name, JSON.stringify(value)];
const flowArgs = (command: string, ...options: Array<[string, unknown]>) => [
  command, '--id', 'flow', ...options.flatMap(([name, value]) => select(name, value)),
];
const sourceChange = (before: string, after: string, result?: object): Case['expected'] =>
  ({ file: 'model.c4', edit: (source) => source.replace(before, after), result });
const stepResult = { changedFiles: ['model.c4'], removedParallelBlocks: [] };
const CHAIN: ViewChainSpec = { segments: [{ source: 'app', target: 'db' }, { target: 'ext' }] };
const MISSING_CHAIN: ViewChainSpec = { segments: [CHAIN.segments[0], { target: 'missing' }] };
const chainFlow: ViewAuthoredFlowSpec = { keyword: 'alt', parts: [{ keyword: 'when', statements: [CHAIN] }] };
const chainPart: ViewAuthoredFlowPartSpec = { keyword: 'when', title: 'Added', statements: [CHAIN] };
const initialSteps = [peer, CHAIN, authoredFlow];
const hopInput = { target: 'app.api', title: 'Added' };
const hopAddress = { path: [0], segment: 0 };
const hopRead = (source: string, target: string, title?: string) => ({
  source: { target: source }, target: { target }, arrow: '->', direction: 'forward', ...(title !== undefined && { title }),
});
const stepRead = (path: number[], source: string, target: string, title?: string) => ({
  type: 'step', path, step: hopRead(source, target, title),
});
const chainRead = (path: number[], ...hops: Array<ReturnType<typeof hopRead>>) => ({
  type: 'chain', path, segments: hops.map((hop, segment) => ({ ...hop, segment })),
});
const basicChainRead = (path: number[]) => chainRead(path, hopRead('app', 'db'), hopRead('db', 'ext'));
const partRead = (keyword: string, path: number[], statements: object[], title?: string) => ({
  keyword, path, statements, ...(title !== undefined && { title }),
});
const blockRead = (keyword: string, path: number[], statements: object[], parts: object[] = [], title?: string) => ({
  type: 'opaque', keyword, path, flow: { keyword, path, statements, parts, ...(title !== undefined && { title }) },
});
const originalRead = (index: number) => stepRead([index], 'app', 'db', 'Original');
const structuredRead = (start: number, alternatives?: object[]) => [
  originalRead(start),
  blockRead('opt', [start + 1], [stepRead([start + 1, 0], 'app', 'db')], [], 'Choice'),
  blockRead('alt', [start + 2], [], alternatives ?? [
    partRead('when', [start + 2, 0], [stepRead([start + 2, 0, 0], 'db', 'ext')], 'Existing'),
    partRead('else', [start + 2, 1], []),
  ]),
  blockRead('try', [start + 3], [], [
    partRead('try', [start + 3, 0], [stepRead([start + 3, 0, 0], 'app', 'db')], 'Primary'),
    partRead('finally', [start + 3, 1], [stepRead([start + 3, 1, 0], 'db', 'app')], 'Close'),
  ]),
];
const chainChange = (before: string, after: string, view = 'flow', result?: object | null): NonNullable<Case['expected']> => ({
  file: 'model.c4', edit: (source) => source.replace(before, after), view, result,
});
const cleanupMove = (path: number[]) => '  moveViewFlowPart: removed the emptied alt at ' + JSON.stringify(path) + " in view 'flow'";

const FLOW_CASES: Case[] = [
  {
    model: 'structuredFlow',
    args: flowArgs('move-view-flow-part', ['--from', branchAddress], ['--to', [2, 2]]),
    mutation: { op: 'moveViewFlowPart', id: 'flow', from: branchAddress, to: [2, 2] },
    call: (m) => m.moveViewFlowPart('flow', branchAddress, [2, 2]),
    expected: { ...chainChange(FLOW_ALT, "    alt {\n      else { }\n      when 'Existing' { db -> ext }\n    }\n"),
      steps: structuredRead(0, [
        partRead('else', [2, 0], []), partRead('when', [2, 1], [stepRead([2, 1, 0], 'db', 'ext')], 'Existing'),
      ]) },
  },
  {
    model: 'movedBranches',
    args: flowArgs('move-view-flow-part', ['--from', { path: [1, 0] }], ['--to', [2, 1]]),
    mutation: { op: 'moveViewFlowPart', id: 'flow', from: { path: [1, 0] }, to: [2, 1] },
    call: (m) => m.moveViewFlowPart('flow', { path: [1, 0] }, [2, 1]),
    output: [cleanupMove([1])],
    expected: { ...chainChange(MOVE_CLEANUP, alternative(MOVE_BRANCH_ONE) + alternative(MOVE_TARGET, MOVE_BRANCH_TWO), 'flow', {
      changedFiles: ['model.c4'], implicitFlowRemovals: [{ kind: 'alt', path: [1], view: 'flow' }],
    }), steps: [
      blockRead('alt', [0], [], [partRead('when', [0, 0], [stepRead([0, 0, 0], 'app', 'db')], 'One')]),
      blockRead('alt', [1], [], [partRead('when', [1, 0], [stepRead([1, 0, 0], 'ext', 'app')], 'Target'),
        partRead('when', [1, 1], [stepRead([1, 1, 0], 'db', 'ext')], 'Two')]),
    ] },
  },
  {
    model: 'structuredFlow',
    args: flowArgs('add-view-chain', ['--path', [0]], ['--chain', CHAIN]),
    mutation: { op: 'addViewChain', id: 'flow', chain: CHAIN, path: [0] },
    call: (m) => m.addViewChain('flow', CHAIN, { path: [0] }),
    expected: { ...chainChange(FLOW_ROOT, '    app -> db -> ext\n' + FLOW_ROOT), steps: [basicChainRead([0]), ...structuredRead(1)] },
  },
  {
    model: 'structuredFlow',
    args: flowArgs('add-view-flow', ['--path', [0]], ['--flow', chainFlow]),
    mutation: { op: 'addViewFlow', id: 'flow', path: [0], flow: chainFlow },
    call: (m) => m.addViewFlow('flow', [0], chainFlow),
    expected: { ...chainChange(FLOW_ROOT, '    alt {\n      when {\n        app -> db -> ext\n      }\n    }\n' + FLOW_ROOT),
      steps: [blockRead('alt', [0], [], [partRead('when', [0, 0], [basicChainRead([0, 0, 0])])]), ...structuredRead(1)] },
  },
  {
    model: 'structuredFlow',
    args: flowArgs('add-view-flow-part', ['--path', [2, 1]], ['--part', chainPart]),
    mutation: { op: 'addViewFlowPart', id: 'flow', path: [2, 1], part: chainPart },
    call: (m) => m.addViewFlowPart('flow', [2, 1], chainPart),
    expected: { ...chainChange('      else { }\n', "      when 'Added' {\n        app -> db -> ext\n      }\n      else { }\n"),
      steps: structuredRead(0, [
        partRead('when', [2, 0], [stepRead([2, 0, 0], 'db', 'ext')], 'Existing'),
        partRead('when', [2, 1], [basicChainRead([2, 1, 0])], 'Added'),
        partRead('else', [2, 2], []),
      ]) },
  },
  {
    model: 'chainWrite',
    args: flowArgs('add-view-chain-segment', ['--address', { path: [0] }], ['--at', 2], ['--segment', hopInput]),
    mutation: { op: 'addViewChainSegment', id: 'flow', address: { path: [0] }, at: 2, segment: hopInput },
    call: (m) => m.addViewChainSegment('flow', { path: [0] }, 2, hopInput),
    expected: { ...chainChange(CHAIN_LINE, CHAIN_LINE.trimEnd() + " -> app.api 'Added'\n"),
      steps: [chainRead([0], hopRead('app', 'db', 'Start'), hopRead('db', 'ext', 'Keep'), hopRead('ext', 'app.api', 'Added')), originalRead(1)] },
  },
  {
    model: 'chainWrite',
    args: flowArgs('remove-view-chain-segment', ['--address', hopAddress]),
    mutation: { op: 'removeViewChainSegment', id: 'flow', address: hopAddress },
    call: (m) => m.removeViewChainSegment('flow', hopAddress),
    expected: { ...chainChange(CHAIN_LINE, "    db -> ext 'Keep'\n"), steps: [stepRead([0], 'db', 'ext', 'Keep'), originalRead(1)] },
  },
  {
    model: 'structuredFlow',
    args: ['add-view', '--id', 'initialized', '--type', 'dynamic', ...select('--steps', initialSteps)],
    mutation: { op: 'addView', id: 'initialized', type: 'dynamic', steps: initialSteps },
    call: (m) => m.addView({ id: 'initialized', type: 'dynamic', steps: initialSteps }),
    expected: { ...chainChange(FLOW_FINALLY + '  }\n', FLOW_FINALLY + '  }\n  dynamic view initialized {\n'
      + "    ext -> app\n    app -> db -> ext\n    loop 'Retry' {\n      opt {\n        ext -> app\n      }\n    }\n"
      + '    autoLayout TopBottom\n  }\n', 'initialized', null), steps: [
        stepRead([0], 'ext', 'app'), basicChainRead([1]),
        blockRead('loop', [2], [blockRead('opt', [2, 0], [stepRead([2, 0, 0], 'ext', 'app')])], [], 'Retry'),
      ] },
  },
  {
    model: 'structuredFlow',
    args: flowArgs('add-view-flow', ['--path', [4]], ['--flow', authoredFlow]),
    mutation: { op: 'addViewFlow', id: 'flow', path: [4], flow: authoredFlow },
    call: (m) => m.addViewFlow('flow', [4], authoredFlow),
    expected: sourceChange(FLOW_FINALLY, FLOW_FINALLY + "    loop 'Retry' {\n      opt {\n        ext -> app\n      }\n    }\n"),
  },
  {
    model: 'structuredFlow',
    args: flowArgs('update-view-flow', ['--address', optAddress], ['--patch', { title: '' }]),
    mutation: { op: 'updateViewFlow', id: 'flow', address: optAddress, patch: { title: '' } },
    call: (m) => m.updateViewFlow('flow', optAddress, { title: '' }),
    expected: sourceChange(FLOW_OPT, "    opt '' { app -> db }\n"),
  },
  {
    model: 'structuredFlow',
    args: flowArgs('add-view-flow-part', ['--path', [2, 1]], ['--part', insertedBranch]),
    mutation: { op: 'addViewFlowPart', id: 'flow', path: [2, 1], part: insertedBranch },
    call: (m) => m.addViewFlowPart('flow', [2, 1], insertedBranch),
    expected: sourceChange('      else { }\n', "      if 'Second' {\n        ext -> app\n      }\n      else { }\n"),
  },
  {
    model: 'structuredFlow',
    args: flowArgs('add-view-flow-part', ['--path', [3]], ['--part', insertedCatch]),
    mutation: { op: 'addViewFlowPart', id: 'flow', path: [3], part: insertedCatch },
    call: (m) => m.addViewFlowPart('flow', [3], insertedCatch),
    expected: sourceChange(FLOW_TRY, FLOW_TRY + '    catch {\n      ext -> app\n    }\n'),
  },
  {
    model: 'structuredBoth',
    args: flowArgs('add-view-flow-part', ['--path', [3]], ['--part', insertedFinally]),
    mutation: { op: 'addViewFlowPart', id: 'flow', path: [3], part: insertedFinally },
    call: (m) => m.addViewFlowPart('flow', [3], insertedFinally),
    expected: sourceChange(FLOW_CATCH, FLOW_CATCH + "    finally 'Finish' {\n      ext -> app\n    }\n"),
  },
  {
    model: 'structuredFlow',
    args: flowArgs('update-view-flow-part', ['--address', branchAddress], ['--patch', { title: null }]),
    mutation: { op: 'updateViewFlowPart', id: 'flow', address: branchAddress, patch: { title: null } },
    call: (m) => m.updateViewFlowPart('flow', branchAddress, { title: null }),
    expected: sourceChange("when 'Existing' { db -> ext }", 'when { db -> ext }'),
  },
  {
    model: 'structuredBoth',
    args: flowArgs('update-view-flow-part', ['--address', catchAddress], ['--patch', { title: 'Recovered' }]),
    mutation: { op: 'updateViewFlowPart', id: 'flow', address: catchAddress, patch: { title: 'Recovered' } },
    call: (m) => m.updateViewFlowPart('flow', catchAddress, { title: 'Recovered' }),
    expected: sourceChange(FLOW_CATCH, "    catch 'Recovered' { ext -> app }\n"),
  },
  {
    model: 'structuredFlow',
    args: flowArgs('update-view-flow-part', ['--address', finallyAddress], ['--patch', { title: '' }]),
    mutation: { op: 'updateViewFlowPart', id: 'flow', address: finallyAddress, patch: { title: '' } },
    call: (m) => m.updateViewFlowPart('flow', finallyAddress, { title: '' }),
    expected: sourceChange("finally 'Close'", "finally ''"),
  },
  {
    model: 'structuredFlow',
    args: flowArgs('remove-view-flow-part', ['--address', finallyAddress]),
    mutation: { op: 'removeViewFlowPart', id: 'flow', address: finallyAddress },
    call: (m) => m.removeViewFlowPart('flow', finallyAddress),
    expected: sourceChange(FLOW_FINALLY, '    // before cleanup\n'),
  },
  {
    model: 'structuredFlow',
    args: flowArgs('add-view-step', ['--path', [1, 0]], ['--step', peer]),
    mutation: { op: 'addViewStep', id: 'flow', path: [1, 0], step: peer },
    call: (m) => m.addViewStep('flow', peer, { path: [1, 0] }),
    expected: sourceChange(FLOW_OPT, "    opt 'Choice' {\n      ext -> app\n      app -> db\n    }\n"),
  },
  {
    model: 'structuredFlow',
    args: flowArgs('update-view-step', ['--address', { path: [1, 0], text: 'app -> db' }], ['--patch', { title: 'Nested' }]),
    mutation: { op: 'updateViewStep', id: 'flow', address: { path: [1, 0], text: 'app -> db' }, patch: { title: 'Nested' } },
    call: (m) => m.updateViewStep('flow', { path: [1, 0], text: 'app -> db' }, { title: 'Nested' }),
    expected: sourceChange(FLOW_OPT, "    opt 'Choice' { app -> db 'Nested' }\n"),
  },
  {
    model: 'structuredFlow',
    args: flowArgs('remove-view-step', ['--address', optAddress]),
    mutation: { op: 'removeViewStep', id: 'flow', address: optAddress },
    call: (m) => m.removeViewStep('flow', optAddress),
    expected: sourceChange(FLOW_OPT, '', stepResult),
  },
  {
    model: 'structuredFlow',
    args: flowArgs('remove-view-step', ['--address', { path: [3, 1, 0] }]),
    mutation: { op: 'removeViewStep', id: 'flow', address: { path: [3, 1, 0] } },
    call: (m) => m.removeViewStep('flow', { path: [3, 1, 0] }),
    output: ["  removeViewStep: removed the emptied finally at [3,1] in view 'flow'"],
    expected: sourceChange(FLOW_FINALLY, '    // before cleanup\n', {
      ...stepResult, implicitFlowRemovals: [{ kind: 'finally', view: 'flow', path: [3, 1] }],
    }),
  },
  {
    model: 'structuredLoose',
    args: flowArgs('move-view-step', ['--from', { path: [0], text: FLOW_LOOSE.trim() }], ['--to', [1, 0]]),
    mutation: { op: 'moveViewStep', id: 'flow', from: { path: [0], text: FLOW_LOOSE.trim() }, to: [1, 0] },
    call: (m) => m.moveViewStep('flow', { path: [0], text: FLOW_LOOSE.trim() }, [1, 0]),
    expected: sourceChange(FLOW_LOOSE + FLOW_ALT, FLOW_ALT.replace('    alt {\n', "    alt {\n      when 'Loose' { app -> ext }\n"), stepResult),
  },
  {
    model: 'structuredFlow',
    args: flowArgs('move-view-step', ['--from', { path: [1, 0] }], ['--to', [4]]),
    mutation: { op: 'moveViewStep', id: 'flow', from: { path: [1, 0] }, to: [4] },
    call: (m) => m.moveViewStep('flow', { path: [1, 0] }, [4]),
    output: ["  moveViewStep: removed the emptied opt at [1] in view 'flow'"],
    expected: sourceChange(FLOW_BODY, FLOW_ROOT + FLOW_ALT + FLOW_TRY + FLOW_FINALLY + '    app -> db\n', {
      ...stepResult, implicitFlowRemovals: [{ kind: 'opt', view: 'flow', path: [1] }],
    }),
  },
  {
    model: 'structuredFlow',
    args: flowArgs('add-view-parallel', ['--statements', [[1], [0]]], ['--steps', [peer]]),
    mutation: { op: 'addViewParallel', id: 'flow', statements: [[1], [0]], steps: [peer] },
    call: (m) => m.addViewParallel('flow', { statements: [[1], [0]], steps: [peer] }),
    expected: sourceChange(FLOW_BODY, FLOW_ALT + FLOW_TRY + FLOW_FINALLY + "    par {\n      opt 'Choice' { app -> db }\n      app -> db 'Original'\n      ext -> app\n    }\n"),
  },
];

const CASES: Case[] = [
  {
    model: 'folders',
    args: ['add-block', '--type', 'views', '--file', 'model.c4'],
    mutation: { op: 'addBlock', type: 'views', file: 'model.c4' },
    output: ['  addBlock: added a views block {"file":"model.c4","index":3}'],
    call: m => m.addBlock('views', 'model.c4'),
    expected: { file: 'model.c4', edit: source => source + '\nviews {\n}\n',
      result: { changedFiles: ['model.c4'], block: { file: 'model.c4', index: 3 } } },
  },
  {
    model: 'folders',
    args: ['remove-block', '--type', 'views', '--block', '{"file":"model.c4","index":2}'],
    mutation: { op: 'removeBlock', type: 'views', block: { file: 'model.c4', index: 2 } },
    output: ['  removeBlock: removed the views block model.c4#2'],
    call: m => m.removeBlock('views', { file: 'model.c4', index: 2 }),
    expected: { file: 'model.c4', edit: source => source.replace("views 'Team' {\n}\n", '') },
  },
  {
    model: 'authoredExtends',
    args: ['update-element-extend', '--fqn', 'app', ...authoredFlags, '--tags', 'updated'],
    mutation: { op: 'updateElementExtend', ...authoredElement, ...authoredPatch },
    output: ["  updateElementExtend: updated an extension of 'app' in 'ext.c4'"],
    call: m => m.updateElementExtend(authoredElement, authoredPatch),
    expected: authoredChange(authoredElementTwo, authoredElementTwo.replace('#second', '#updated')),
  },
  {
    model: 'authoredExtends',
    args: ['remove-element-extend', '--fqn', 'app', ...authoredFlags],
    mutation: { op: 'removeElementExtend', ...authoredElement },
    output: ["  removeElementExtend: removed an extension of 'app' in 'ext.c4'"],
    call: m => m.removeElementExtend(authoredElement),
    expected: authoredChange(authoredElementTwo, ''),
  },
  {
    model: 'authoredExtends',
    args: ['update-relationship-extend', '--source', 'app', '--target', 'other', '--match-title', 'calls', ...authoredFlags, '--tags', 'updated'],
    mutation: { op: 'updateRelationshipExtend', ...authoredRelation, ...authoredPatch },
    output: ["  updateRelationshipExtend: updated a relationship extension in 'ext.c4'"],
    call: m => m.updateRelationshipExtend(authoredRelation, authoredPatch),
    expected: authoredChange(authoredRelationTwo, authoredRelationTwo.replace('#second', '#updated')),
  },
  {
    model: 'authoredExtends',
    args: ['remove-relationship-extend', '--source', 'app', '--target', 'other', '--match-title', 'calls', ...authoredFlags],
    mutation: { op: 'removeRelationshipExtend', ...authoredRelation },
    output: ["  removeRelationshipExtend: removed a relationship extension in 'ext.c4'"],
    call: m => m.removeRelationshipExtend(authoredRelation),
    expected: authoredChange(authoredRelationTwo, ''),
  },
  {
    model: 'authoredExtends',
    args: ['update-deployment-extend', '--node', 'prod', ...authoredFlags, '--tags', 'updated'],
    mutation: { op: 'updateDeploymentExtend', ...authoredDeployment, ...authoredPatch },
    output: ["  updateDeploymentExtend: updated an extension of 'prod' in 'ext.c4'"],
    call: m => m.updateDeploymentExtend(authoredDeployment, authoredPatch),
    expected: authoredChange(authoredDeploymentTwo, authoredDeploymentTwo.replace('#second', '#updated')),
  },
  {
    model: 'metadataOccurrence',
    args: ['edit-metadata-occurrence', '--owner', JSON.stringify(occurrenceOwner), '--edit', JSON.stringify(occurrenceEdit)],
    mutation: { op: 'editMetadataOccurrence', owner: occurrenceOwner, edit: occurrenceEdit },
    output: [
      '  editMetadataOccurrence: changed model.c4; block 1 read',
      `    subject element app  model.c4:5:3 (${occurrenceApp.offset}-${occurrenceApp.end})  present  changed` +
        '  before {"owner":["a","b"]}  after {"owner":["a","c"]}',
    ],
    call: m => m.editMetadataOccurrence(occurrenceOwner, occurrenceEdit),
    expected: {
      file: 'model.c4', edit: source => source.replace("owner 'b'", "owner 'c'"),
      result: {
        changedFiles: ['model.c4'], block: 1, blockRead: true,
        subjects: [{
          type: 'element', fqn: 'app', file: 'model.c4', sourceRange: { ...occurrenceApp, line: 4, column: 2 }, present: true,
          before: { owner: ['a', 'b'] }, after: { owner: ['a', 'c'] }, changed: true,
        }],
      },
    },
  },
  ...FLOW_CASES,
  {
    model: 'transport',
    args: ['add-import', '--project', 'consumer', '--provider', 'provider', '--name', 'providerRoot', '--file', transportFile],
    mutation: { op: 'addImport', project: 'provider', name: 'providerRoot', file: transportFile },
    call: m => m.addImport({ project: 'provider', name: 'providerRoot', file: transportFile }),
    output: ["  addImport: imported 'providerRoot' from 'provider'"],
    expected: { file: transportFile, edit: () => transportModel + transportImport },
  },
  {
    model: 'transportImport',
    args: ['update-import', '--project', 'consumer', '--provider', 'provider', '--name', 'providerRoot', '--file', transportFile,
      '--patch', '{"project":"replacement"}'],
    mutation: { op: 'updateImport', project: 'provider', name: 'providerRoot', file: transportFile, patch: { project: 'replacement' } },
    call: m => m.updateImport({ project: 'provider', name: 'providerRoot', file: transportFile }, { project: 'replacement' }),
    output: ["  updateImport: updated an import in 'consumer/model.c4'"],
    expected: { file: transportFile, edit: () => "import providerRoot from 'replacement'\n" + transportModel },
  },
  {
    model: 'transportImport',
    args: ['remove-import', '--project', 'consumer', '--provider', 'provider', '--name', 'providerRoot', '--file', transportFile],
    mutation: { op: 'removeImport', project: 'provider', name: 'providerRoot', file: transportFile },
    call: m => m.removeImport({ project: 'provider', name: 'providerRoot', file: transportFile }),
    output: ["  removeImport: removed an import from 'consumer/model.c4'"],
    expected: { file: transportFile, edit: () => transportModel },
  },
  {
    model: 'transport',
    args: ['add-library-icon', '--project', 'consumer', '--name', 'tech:parity-mark', '--file', transportFile],
    mutation: { op: 'addLibraryIcon', name: 'tech:parity-mark', file: transportFile },
    call: m => m.addLibraryIcon({ name: 'tech:parity-mark', file: transportFile }),
    output: ["  addLibraryIcon: declared 'tech:parity-mark'"],
    expected: { file: transportFile, edit: () => transportModel + '\n' + transportIcon },
  },
  {
    model: 'transportIcon',
    args: ['remove-library-icon', '--project', 'consumer', '--name', 'tech:parity-mark', '--file', transportFile],
    mutation: { op: 'removeLibraryIcon', name: 'tech:parity-mark', file: transportFile },
    call: m => m.removeLibraryIcon({ name: 'tech:parity-mark', file: transportFile }),
    output: ["  removeLibraryIcon: removed an icon from 'consumer/model.c4'"],
    expected: { file: transportFile, edit: () => transportModel },
  },
  {
    model: 'transportIcon',
    args: ['rename-library-icon', '--project', 'consumer', '--name', 'tech:parity-mark', '--new-name', 'tech:parity-renamed', '--file', transportFile],
    mutation: { op: 'renameLibraryIcon', name: 'tech:parity-mark', newName: 'tech:parity-renamed', file: transportFile },
    call: m => m.renameLibraryIcon({ name: 'tech:parity-mark', file: transportFile }, 'tech:parity-renamed'),
    output: ["  renameLibraryIcon: renamed 'tech:parity-mark' to 'tech:parity-renamed'"],
    expected: { file: transportFile, edit: () => 'likec4lib {\n  icons {\n    tech:parity-renamed\n  }\n}\n' + transportModel },
  },
  {
    model: 'zones',
    args: ['rename-element', '--fqn', 'shop.db', '--new-name', 'storage'],
    mutation: { op: 'renameElement', fqn: 'shop.db', newName: 'storage' },
    output: ["  renameElement: renamed 'shop.db' to 'shop.storage'"],
    call: (m) => m.renameElement('shop.db', 'storage'),
  },
  {
    model: 'spec',
    args: ['move-element', '--fqn', 'other', '--parent', 'app'],
    mutation: { op: 'moveElement', fqn: 'other', parent: 'app' },
    output: ["  moveElement: moved 'other' to 'app.other'"],
    call: (m) => m.moveElement('other', { parent: 'app' }),
  },
  {
    model: 'spec',
    args: ['move-element', '--fqn', 'app.api', '--unset-parent', '--file', 'model.c4'],
    mutation: { op: 'moveElement', fqn: 'app.api', parent: null, file: 'model.c4' },
    output: ["  moveElement: moved 'app.api' to 'api'"],
    call: (m) => m.moveElement('app.api', { parent: null, file: 'model.c4' }),
  },
  {
    model: 'zones',
    args: [
      'add-kind', '--type', 'element', '--name', 'gateway', '--file', 'spec.c4', '--title', 'Gateway', '--summary', 'Entry point',
      '--description', 'Routes requests', '--technology', 'Envoy', '--tags', 'edge', '--links', LINKS_JSON,
    ],
    mutation: {
      op: 'addKind', type: 'element', name: 'gateway', file: 'spec.c4', title: 'Gateway', summary: 'Entry point',
      description: 'Routes requests', technology: 'Envoy', tags: ['edge'], links: LINKS,
    },
    output: ["  addKind: declared the element kind 'gateway'"],
    call: (m) =>
      m.addKind('element', 'gateway', {
        file: 'spec.c4', title: 'Gateway', summary: 'Entry point', description: 'Routes requests', technology: 'Envoy', tags: ['edge'], links: LINKS,
      }),
  },
  {
    model: 'zones',
    args: [
      'update-kind', '--type', 'element', '--name', 'service', '--title', 'Service', '--summary', 'A service',
      '--description', 'Runs code', '--tags', '["public"]', '--links', LINKS_JSON,
    ],
    mutation: {
      op: 'updateKind', type: 'element', name: 'service', title: 'Service', summary: 'A service', description: 'Runs code', tags: ['public'], links: LINKS,
    },
    output: ["  updateKind: changed the element kind 'service'"],
    call: (m) =>
      m.updateKind('element', 'service', { title: 'Service', summary: 'A service', description: 'Runs code', tags: ['public'], links: LINKS }),
  },
  {
    model: 'zones',
    args: ['update-kind', '--type', 'element', '--name', 'service', '--unset-technology'],
    mutation: { op: 'updateKind', type: 'element', name: 'service', technology: null },
    output: ["  updateKind: changed the element kind 'service'"],
    call: (m) => m.updateKind('element', 'service', { technology: null }),
  },
  {
    model: 'zones',
    args: ['add-tag', '--name', 'beta', '--file', 'spec.c4'],
    mutation: { op: 'addTag', name: 'beta', file: 'spec.c4' },
    output: ["  addTag: declared the tag 'beta'"],
    call: (m) => m.addTag('beta', { file: 'spec.c4' }),
    expected: { file: 'spec.c4', edit: (source) => source.replace(/\n}\n$/, '\n  tag beta\n}\n') },
  },
  {
    model: 'palette',
    args: ['add-tag', '--name', 'marked', '--color', 'accent'],
    mutation: { op: 'addTag', name: 'marked', color: 'accent' },
    output: ["  addTag: declared the tag 'marked'"],
    call: (m) => m.addTag('marked', { color: 'accent' }),
    expected: { file: 'palette.c4', edit: (source) => source.replace('  tag plain\n', '  tag plain\n  tag marked { color accent }\n') },
  },
  {
    model: 'palette',
    args: ['update-tag', '--name', 'live', '--color', 'accent'],
    mutation: { op: 'updateTag', name: 'live', color: 'accent' },
    output: ["  updateTag: changed the color of the tag 'live'"],
    call: (m) => m.updateTag('live', { color: 'accent' }),
    expected: { file: 'palette.c4', edit: (source) => source.replace('tag live { color red }', 'tag live { color accent }') },
  },
  {
    model: 'palette',
    args: ['update-tag', '--name', 'live', '--unset-color'],
    mutation: { op: 'updateTag', name: 'live', color: null },
    output: ["  updateTag: changed the color of the tag 'live'"],
    call: (m) => m.updateTag('live', { color: null }),
    expected: { file: 'palette.c4', edit: (source) => source.replace('tag live { color red }', 'tag live { }') },
  },
  {
    model: 'palettePlacement',
    args: ['add-color', '--name', 'ink', '--value', 'rgba(24, 96, 160, 50%)', '--file', 'z-palette.c4'],
    mutation: { op: 'addColor', name: 'ink', value: 'rgba(24, 96, 160, 50%)', file: 'z-palette.c4' },
    output: ["  addColor: declared the color 'ink'"],
    call: (m) => m.addColor('ink', 'rgba(24, 96, 160, 50%)', { file: 'z-palette.c4' }),
    expected: { file: 'z-palette.c4', edit: (source) => source.replace('  tag plain\n', '  tag plain\n  color ink rgba(24, 96, 160, 50%)\n') },
  },
  {
    model: 'palette',
    args: ['update-color', '--name', 'accent', '--value', '#ddaacc'],
    mutation: { op: 'updateColor', name: 'accent', value: '#ddaacc' },
    output: ["  updateColor: changed the color 'accent'"],
    call: (m) => m.updateColor('accent', '#ddaacc'),
    expected: { file: 'palette.c4', edit: (source) => source.replace('color accent #abcdef', 'color accent #ddaacc') },
  },
  {
    model: 'palette',
    args: ['rename-color', '--name', 'accent', '--new-name', 'ink'],
    mutation: { op: 'renameColor', name: 'accent', newName: 'ink' },
    output: ["  renameColor: renamed the color 'accent' to 'ink'"],
    call: (m) => m.renameColor('accent', 'ink'),
    expected: { file: 'palette.c4', edit: (source) => source.replace('color accent #abcdef', 'color ink #abcdef') },
  },
  {
    model: 'palette',
    args: ['remove-color', '--name', 'accent'],
    mutation: { op: 'removeColor', name: 'accent' },
    output: ["  removeColor: removed the color 'accent'"],
    call: (m) => m.removeColor('accent'),
    expected: { file: 'palette.c4', edit: (source) => source.replace('  color accent #abcdef\n', '') },
  },
  {
    model: 'zones',
    args: ['rename-kind', '--type', 'element', '--name', 'worker', '--new-name', 'job'],
    mutation: { op: 'renameKind', type: 'element', name: 'worker', newName: 'job' },
    output: ["  renameKind: renamed the element kind 'worker' to 'job'"],
    call: (m) => m.renameKind('element', 'worker', 'job'),
  },
  {
    model: 'spec',
    args: ['remove-kind', '--type', 'element', '--name', 'unused'],
    mutation: { op: 'removeKind', type: 'element', name: 'unused' },
    output: ["  removeKind: removed the element kind 'unused'"],
    call: (m) => m.removeKind('element', 'unused'),
  },
  {
    model: 'zones',
    args: ['rename-tag', '--name', 'replica', '--new-name', 'standby'],
    mutation: { op: 'renameTag', name: 'replica', newName: 'standby' },
    output: ["  renameTag: renamed the tag 'replica' to 'standby'"],
    call: (m) => m.renameTag('replica', 'standby'),
  },
  {
    model: 'spec',
    args: ['remove-tag', '--name', 'old'],
    mutation: { op: 'removeTag', name: 'old' },
    output: ["  removeTag: removed the tag 'old'"],
    call: (m) => m.removeTag('old'),
  },
  {
    model: 'zones',
    args: ['add-element-extend', '--fqn', 'shop.web', '--file', 'model.c4', '--tags', 'internal', '--links', LINKS_JSON, '--metadata', '{"owner":"team-b"}'],
    mutation: { op: 'addElementExtend', fqn: 'shop.web', file: 'model.c4', tags: ['internal'], links: LINKS, metadata: { owner: 'team-b' } },
    output: ["  addElementExtend: added an extend block of 'shop.web' in 'model.c4'"],
    call: (m) => m.addElementExtend('shop.web', { file: 'model.c4', tags: ['internal'], links: LINKS, metadata: { owner: 'team-b' } }),
  },
  {
    model: 'zones',
    args: [
      'add-relationship-extend', '--source', 'shop.web', '--target', 'shop.api', '--match-title', 'calls', '--match-bidirectional', 'false',
      '--file', 'model.c4', '--tags', 'public', '--links', LINKS_JSON, '--metadata', '{"owner":"team-b"}',
    ],
    mutation: {
      op: 'addRelationshipExtend', source: 'shop.web', target: 'shop.api', matchTitle: 'calls', matchBidirectional: false,
      file: 'model.c4', tags: ['public'], links: LINKS, metadata: { owner: 'team-b' },
    },
    output: ["  addRelationshipExtend: added an extend block of 'shop.web' -> 'shop.api' in 'model.c4'"],
    call: (m) =>
      m.addRelationshipExtend(
        { source: 'shop.web', target: 'shop.api', matchTitle: 'calls', matchBidirectional: false },
        { file: 'model.c4', tags: ['public'], links: LINKS, metadata: { owner: 'team-b' } },
      ),
  },
  {
    model: 'zones',
    args: ['add-relationship-extend', '--source', 'shop.api', '--target', 'shop.db', '--position', RS_JSON, '--file', 'model.c4', '--tags', 'internal', '--shared'],
    mutation: { op: 'addRelationshipExtend', source: 'shop.api', target: 'shop.db', position: RS, file: 'model.c4', tags: ['internal'], shared: true },
    output: ["  addRelationshipExtend: added an extend block of 'shop.api' -> 'shop.db' in 'model.c4'"],
    call: (m) => m.addRelationshipExtend({ source: 'shop.api', target: 'shop.db', position: RS }, { file: 'model.c4', tags: ['internal'], shared: true }),
  },
  {
    model: 'flows',
    args: ['add-relationship-extend', '--source', 'portal.web', '--target', 'portal.gateway', '--match-kind', 'call', '--file', 'model.c4', '--tags', 'draft'],
    mutation: { op: 'addRelationshipExtend', source: 'portal.web', target: 'portal.gateway', matchKind: 'call', file: 'model.c4', tags: ['draft'] },
    output: ["  addRelationshipExtend: added an extend block of 'portal.web' -> 'portal.gateway' in 'model.c4'"],
    call: (m) => m.addRelationshipExtend({ source: 'portal.web', target: 'portal.gateway', matchKind: 'call' }, { file: 'model.c4', tags: ['draft'] }),
  },
  {
    model: 'zones',
    args: [
      'update-relationship', '--source', 'shop.web', '--target', 'shop.api', '--match-title', 'calls', '--match-bidirectional', 'false',
      '--label', 'requests', '--description', 'Browses', '--technology', 'HTTPS', '--tags', 'public', '--links', LINKS_JSON,
      '--metadata', '{"owner":"team-b"}', '--style', '{"line":"dashed"}',
    ],
    mutation: {
      op: 'updateRelationship', source: 'shop.web', target: 'shop.api', matchTitle: 'calls', matchBidirectional: false, label: 'requests',
      description: 'Browses', technology: 'HTTPS', tags: ['public'], links: LINKS, metadata: { owner: 'team-b' }, style: { line: 'dashed' },
    },
    call: (m) =>
      m.updateRelationship(
        { source: 'shop.web', target: 'shop.api', matchTitle: 'calls', matchBidirectional: false },
        { label: 'requests', description: 'Browses', technology: 'HTTPS', tags: ['public'], links: LINKS, metadata: { owner: 'team-b' }, style: { line: 'dashed' } },
      ),
  },
  {
    model: 'zones',
    args: ['update-relationship', '--source', 'shop.api', '--target', 'shop.db', '--position', RS_JSON, '--technology', 'SQL'],
    mutation: { op: 'updateRelationship', source: 'shop.api', target: 'shop.db', position: RS, technology: 'SQL' },
    call: (m) => m.updateRelationship({ source: 'shop.api', target: 'shop.db', position: RS }, { technology: 'SQL' }),
  },
  {
    model: 'flows',
    args: ['update-relationship', '--source', 'portal.web', '--target', 'portal.gateway', '--match-kind', 'call', '--technology', 'HTTP'],
    mutation: { op: 'updateRelationship', source: 'portal.web', target: 'portal.gateway', matchKind: 'call', technology: 'HTTP' },
    call: (m) => m.updateRelationship({ source: 'portal.web', target: 'portal.gateway', matchKind: 'call' }, { technology: 'HTTP' }),
  },
  {
    model: 'flows',
    args: [
      'add-view', '--id', 'overview', '--type', 'element', '--target', 'portal', '--title', 'Overview', '--includes', '["*","mailer"]',
      '--auto-layout', 'LeftRight', '--description', 'The portal', '--file', 'platform.c4',
    ],
    mutation: {
      op: 'addView', id: 'overview', type: 'element', target: 'portal', title: 'Overview', includes: ['*', 'mailer'],
      autoLayout: 'LeftRight', description: 'The portal', file: 'platform.c4',
    },
    call: (m) =>
      m.addView({
        id: 'overview', type: 'element', target: 'portal', title: 'Overview', includes: ['*', 'mailer'],
        autoLayout: 'LeftRight', description: 'The portal', file: 'platform.c4',
      }),
  },
  {
    model: 'flows',
    args: ['add-view', '--id', 'wider', '--type', 'element', '--extends', 'platform', '--unset-auto-layout'],
    mutation: { op: 'addView', id: 'wider', type: 'element', extends: 'platform', autoLayout: null },
    call: (m) => m.addView({ id: 'wider', type: 'element', extends: 'platform', autoLayout: null }),
  },
  {
    model: 'zones',
    args: [
      'add-deployment-node', '--parent', 'prod.eu', '--name', 'vm4', '--kind', 'host', '--title', 'VM 4', '--summary', 'Spare host',
      '--description', 'Standby', '--technology', 'KVM', '--tags', 'edge', '--links', LINKS_JSON, '--style', '{"color":"green"}',
      '--metadata', '{"owner":"ops"}',
    ],
    mutation: {
      op: 'addDeploymentNode', parent: 'prod.eu', name: 'vm4', kind: 'host', title: 'VM 4', summary: 'Spare host', description: 'Standby',
      technology: 'KVM', tags: ['edge'], links: LINKS, style: { color: 'green' }, metadata: { owner: 'ops' },
    },
    output: ["  addDeploymentNode: created 'prod.eu.vm4'"],
    call: (m) =>
      m.addDeploymentNode('prod.eu', {
        name: 'vm4', kind: 'host', title: 'VM 4', summary: 'Spare host', description: 'Standby', technology: 'KVM', tags: ['edge'],
        links: LINKS, style: { color: 'green' }, metadata: { owner: 'ops' },
      }),
  },
  {
    model: 'zones',
    args: ['add-deployment-node', '--name', 'staging', '--kind', 'environment', '--file', 'ext/eu.c4'],
    mutation: { op: 'addDeploymentNode', name: 'staging', kind: 'environment', file: 'ext/eu.c4' },
    output: ["  addDeploymentNode: created 'staging'"],
    call: (m) => m.addDeploymentNode(null, { name: 'staging', kind: 'environment', file: 'ext/eu.c4' }),
  },
  {
    model: 'zones',
    args: [
      'update-deployment-node', '--id', 'prod.eu.vm2', '--title', 'VM 2', '--summary', 'Web host', '--description', 'Serves', '--technology', 'Xen',
      '--tags', 'public', '--links', LINKS_JSON, '--style', '{"color":"red"}', '--metadata', '{"owner":"ops"}',
    ],
    mutation: {
      op: 'updateDeploymentNode', id: 'prod.eu.vm2', title: 'VM 2', summary: 'Web host', description: 'Serves', technology: 'Xen',
      tags: ['public'], links: LINKS, style: { color: 'red' }, metadata: { owner: 'ops' },
    },
    call: (m) =>
      m.updateDeploymentNode('prod.eu.vm2', {
        title: 'VM 2', summary: 'Web host', description: 'Serves', technology: 'Xen', tags: ['public'], links: LINKS, style: { color: 'red' },
        metadata: { owner: 'ops' },
      }),
  },
  {
    model: 'zones',
    args: ['remove-deployment-node', '--id', 'prod.eu.vm3', '--cascade'],
    mutation: { op: 'removeDeploymentNode', id: 'prod.eu.vm3', cascade: true },
    output: ["  removeDeploymentNode: removed 'prod.eu.vm3' (1 relationship(s) also removed)"],
    call: (m) => m.removeDeploymentNode('prod.eu.vm3', { cascade: true }),
  },
  {
    model: 'zones',
    args: [
      'add-deployment-instance', '--node', 'prod.eu.vm2', '--element', 'shop.api', '--name', 'api3', '--title', 'API 3', '--summary', 'Third',
      '--description', 'Extra', '--technology', 'Go', '--tags', 'replica', '--links', LINKS_JSON, '--style', '{"color":"green"}',
      '--metadata', '{"tier":"bronze"}',
    ],
    mutation: {
      op: 'addDeploymentInstance', node: 'prod.eu.vm2', element: 'shop.api', name: 'api3', title: 'API 3', summary: 'Third', description: 'Extra',
      technology: 'Go', tags: ['replica'], links: LINKS, style: { color: 'green' }, metadata: { tier: 'bronze' },
    },
    output: ["  addDeploymentInstance: created 'prod.eu.vm2.api3'"],
    call: (m) =>
      m.addDeploymentInstance('prod.eu.vm2', {
        element: 'shop.api', name: 'api3', title: 'API 3', summary: 'Third', description: 'Extra', technology: 'Go', tags: ['replica'],
        links: LINKS, style: { color: 'green' }, metadata: { tier: 'bronze' },
      }),
  },
  {
    model: 'zones',
    args: [
      'update-deployment-instance', '--id', 'prod.eu.vm1.api', '--title', 'Primary API', '--summary', 'Main', '--description', 'Serves',
      '--technology', 'Go', '--tags', 'primary', '--links', LINKS_JSON, '--style', '{"color":"green"}', '--metadata', '{"tier":"gold"}',
    ],
    mutation: {
      op: 'updateDeploymentInstance', id: 'prod.eu.vm1.api', title: 'Primary API', summary: 'Main', description: 'Serves', technology: 'Go',
      tags: ['primary'], links: LINKS, style: { color: 'green' }, metadata: { tier: 'gold' },
    },
    call: (m) =>
      m.updateDeploymentInstance('prod.eu.vm1.api', {
        title: 'Primary API', summary: 'Main', description: 'Serves', technology: 'Go', tags: ['primary'], links: LINKS, style: { color: 'green' },
        metadata: { tier: 'gold' },
      }),
  },
  {
    model: 'zones',
    args: ['remove-deployment-instance', '--id', 'prod.eu.cache', '--cascade'],
    mutation: { op: 'removeDeploymentInstance', id: 'prod.eu.cache', cascade: true },
    output: ["  removeDeploymentInstance: removed 'prod.eu.cache'"],
    call: (m) => m.removeDeploymentInstance('prod.eu.cache', { cascade: true }),
  },
  {
    model: 'zones',
    args: [
      'add-deployment-relationship', '--source', '{"id":"prod.eu.vm2.web"}', '--target', '{"id":"prod.eu.vm1.db"}', '--kind', 'calls',
      '--bidirectional', '--title', 'reads', '--description', 'Direct read', '--technology', 'SQL', '--tags', 'internal', '--links', LINKS_JSON,
      '--metadata', '{"owner":"ops"}', '--style', '{"line":"dashed"}', '--file', 'deployment.c4',
    ],
    mutation: {
      op: 'addDeploymentRelationship', source: WEB, target: DB, kind: 'calls', bidirectional: true, title: 'reads', description: 'Direct read',
      technology: 'SQL', tags: ['internal'], links: LINKS, metadata: { owner: 'ops' }, style: { line: 'dashed' }, file: 'deployment.c4',
    },
    call: (m) =>
      m.addDeploymentRelationship(WEB, DB, {
        kind: 'calls', bidirectional: true, title: 'reads', description: 'Direct read', technology: 'SQL', tags: ['internal'], links: LINKS,
        metadata: { owner: 'ops' }, style: { line: 'dashed' }, file: 'deployment.c4',
      }),
  },
  {
    model: 'zones',
    args: [
      'update-deployment-relationship', '--source', '{"id":"prod.eu.vm1.api"}', '--target', '{"id":"prod.eu.vm1.db"}', '--match-title', 'queries',
      '--title', 'reads', '--description', 'Reads rows', '--technology', 'SQL', '--tags', 'internal', '--links', LINKS_JSON,
      '--metadata', '{"owner":"ops"}', '--style', '{"line":"dashed"}',
    ],
    mutation: {
      op: 'updateDeploymentRelationship', source: API, target: DB, matchTitle: 'queries', title: 'reads', description: 'Reads rows',
      technology: 'SQL', tags: ['internal'], links: LINKS, metadata: { owner: 'ops' }, style: { line: 'dashed' },
    },
    call: (m) =>
      m.updateDeploymentRelationship(
        { source: API, target: DB, title: 'queries' },
        { title: 'reads', description: 'Reads rows', technology: 'SQL', tags: ['internal'], links: LINKS, metadata: { owner: 'ops' }, style: { line: 'dashed' } },
      ),
  },
  {
    model: 'zones',
    args: ['update-deployment-relationship', '--source', '{"id":"prod.eu.vm1.api"}', '--target', '{"id":"prod.eu.vm1.api2"}', '--match-kind', 'calls', '--technology', 'HTTP'],
    mutation: { op: 'updateDeploymentRelationship', source: API, target: API2, matchKind: 'calls', technology: 'HTTP' },
    call: (m) => m.updateDeploymentRelationship({ source: API, target: API2, kind: 'calls' }, { technology: 'HTTP' }),
  },
  {
    model: 'zones',
    args: ['remove-deployment-relationship', '--source', '{"id":"prod.eu.vm2"}', '--target', '{"id":"prod.eu.vm1"}', '--match-kind', 'syncs', '--match-title', 'mirrors'],
    mutation: { op: 'removeDeploymentRelationship', source: VM2, target: VM1, matchKind: 'syncs', matchTitle: 'mirrors' },
    call: (m) => m.removeDeploymentRelationship({ source: VM2, target: VM1, kind: 'syncs', title: 'mirrors' }),
  },
  {
    model: 'zones',
    args: ['add-deployment-extend', '--node', 'prod.eu.vm2', '--file', 'deployment.c4', '--tags', 'internal', '--links', LINKS_JSON, '--metadata', '{"owner":"ops"}'],
    mutation: { op: 'addDeploymentExtend', node: 'prod.eu.vm2', file: 'deployment.c4', tags: ['internal'], links: LINKS, metadata: { owner: 'ops' } },
    call: (m) => m.addDeploymentExtend('prod.eu.vm2', { file: 'deployment.c4', tags: ['internal'], links: LINKS, metadata: { owner: 'ops' } }),
  },
  {
    model: 'zones',
    args: ['remove-deployment-extend', '--node', 'prod.eu', '--file', 'ext/eu.c4', '--occurrence', '1'],
    mutation: { op: 'removeDeploymentExtend', node: 'prod.eu', file: 'ext/eu.c4', occurrence: 1 },
    output: ["  removeDeploymentExtend: removed 'extend prod.eu' in 'ext/eu.c4' (1 relationship(s) also removed)"],
    call: (m) => m.removeDeploymentExtend({ node: 'prod.eu', file: 'ext/eu.c4', occurrence: 1 }),
  },
  {
    model: 'flows',
    args: ['update-view', '--id', 'landing', '--title', 'Home', '--description', 'Start here', '--tags', 'draft', '--links', LINKS_JSON, '--auto-layout', 'TopBottom'],
    mutation: { op: 'updateView', id: 'landing', title: 'Home', description: 'Start here', tags: ['draft'], links: LINKS, autoLayout: 'TopBottom' },
    call: (m) => m.updateView('landing', { title: 'Home', description: 'Start here', tags: ['draft'], links: LINKS, autoLayout: 'TopBottom' }),
  },
  {
    model: 'flows',
    args: ['update-view', '--id', 'landing', '--unset-title', '--unset-description', '--unset-auto-layout'],
    mutation: { op: 'updateView', id: 'landing', title: null, description: null, autoLayout: null },
    call: (m) => m.updateView('landing', { title: null, description: null, autoLayout: null }),
  },
  {
    model: 'flows',
    args: ['add-view-rule', '--id', 'landing', '--rule', '{"kind":"exclude","expression":"mailer"}', '--before', '{"index":0}'],
    mutation: { op: 'addViewRule', id: 'landing', rule: { kind: 'exclude', expression: 'mailer' }, before: { index: 0 } },
    call: (m) => m.addViewRule('landing', { kind: 'exclude', expression: 'mailer' }, { before: { index: 0 } }),
  },
  {
    model: 'grouped',
    args: ['add-view-rule', '--id', 'v', '--rule', '{"kind":"include","expression":"cloud.db"}', '--into', '{"index":0}'],
    mutation: { op: 'addViewRule', id: 'v', rule: { kind: 'include', expression: 'cloud.db' }, into: { index: 0 } },
    call: (m) => m.addViewRule('v', { kind: 'include', expression: 'cloud.db' }, { into: { index: 0 } }),
  },
  {
    model: 'flows',
    args: ['add-view-rule', '--id', 'landing', '--rule', '{"kind":"style","targets":"portal.web","style":{"color":"red"},"notation":"Web"}'],
    mutation: { op: 'addViewRule', id: 'landing', rule: { kind: 'style', targets: 'portal.web', style: { color: 'red' }, notation: 'Web' } },
    call: (m) => m.addViewRule('landing', { kind: 'style', targets: 'portal.web', style: { color: 'red' }, notation: 'Web' }),
  },
  {
    model: 'flows',
    args: [
      'replace-view-rule',
      '--id',
      'platform',
      '--address',
      '{"index":1,"text":"exclude jobs"}',
      '--rule',
      '{"kind":"group","title":"Jobs","rules":[{"kind":"group","rules":[{"kind":"include","expression":"jobs"}]}]}',
    ],
    mutation: {
      op: 'replaceViewRule',
      id: 'platform',
      address: { index: 1, text: 'exclude jobs' },
      rule: { kind: 'group', title: 'Jobs', rules: [{ kind: 'group', rules: [{ kind: 'include', expression: 'jobs' }] }] },
    },
    call: (m) =>
      m.replaceViewRule(
        'platform',
        { index: 1, text: 'exclude jobs' },
        { kind: 'group', title: 'Jobs', rules: [{ kind: 'group', rules: [{ kind: 'include', expression: 'jobs' }] }] },
      ),
  },
  {
    model: 'flows',
    args: ['replace-view-rule', '--id', 'platform', '--address', '{"index":1}', '--rule', '{"kind":"exclude","expression":"portal.jobs"}'],
    mutation: { op: 'replaceViewRule', id: 'platform', address: { index: 1 }, rule: { kind: 'exclude', expression: 'portal.jobs' } },
    call: (m) => m.replaceViewRule('platform', { index: 1 }, { kind: 'exclude', expression: 'portal.jobs' }),
  },
  ...(
    [
      ['rules', ['--id', 'v', '--order', '3'], { id: 'v', order: 3 }],
      ['rules', ['--id', 'v', '--unset-order'], { id: 'v', order: null }],
      ['rules', ['--id', 'v', '--routing', 'ortho'], { id: 'v', routing: 'ortho' }],
      ['flows', ['--id', 'checkout', '--variant', 'diagram'], { id: 'checkout', variant: 'diagram' }],
      ['rules', ['--id', 'v', '--routing', 'spline'], { id: 'v', routing: 'spline' }],
      ['flows', ['--id', 'delivery', '--variant', 'sequence'], { id: 'delivery', variant: 'sequence' }],
    ] as const
  ).map(
    ([model, flags, fields]): Case => ({
      model,
      args: ['update-view', ...flags],
      mutation: { op: 'updateView', ...fields },
      call: (m) => {
        const { id, ...patch } = fields as { id: string };
        return m.updateView(id, patch);
      },
    }),
  ),
  {
    model: 'rules',
    args: ['update-view-rule', '--id', 'v', '--address', '{"index":1}', '--patch', '{"kind":"style","style":{"color":"amber","shape":"cylinder"}}'],
    mutation: { op: 'updateViewRule', id: 'v', address: { index: 1 }, patch: { kind: 'style', style: { color: 'amber', shape: 'cylinder' } } },
    call: (m) => m.updateViewRule('v', { index: 1 }, { kind: 'style', style: { color: 'amber', shape: 'cylinder' } }),
  },
  {
    model: 'rules',
    args: ['update-view-rule', '--id', 'v', '--address', '{"index":1}', '--patch', '{"kind":"style","notation":null}'],
    mutation: { op: 'updateViewRule', id: 'v', address: { index: 1 }, patch: { kind: 'style', notation: null } },
    call: (m) => m.updateViewRule('v', { index: 1 }, { kind: 'style', notation: null }),
  },
  {
    model: 'rules',
    args: ['move-view-rule', '--id', 'v', '--from', '{"index":3,"text":"global predicate pg"}', '--to', '[1]'],
    mutation: { op: 'moveViewRule', id: 'v', from: { index: 3, text: 'global predicate pg' }, to: [1] },
    call: (m) => m.moveViewRule('v', { index: 3, text: 'global predicate pg' }, [1]),
  },
  {
    model: 'flows',
    args: ['remove-view-rule', '--id', 'platform', '--address', '{"index":1,"text":"exclude jobs"}'],
    mutation: { op: 'removeViewRule', id: 'platform', address: { index: 1, text: 'exclude jobs' } },
    call: (m) => m.removeViewRule('platform', { index: 1, text: 'exclude jobs' }),
  },
  {
    model: 'blocks',
    args: ['update-views-block', '--block', BLOCK_JSON, '--folder', 'Main'],
    mutation: { op: 'updateViewsBlock', block: BLOCK, folder: 'Main' },
    call: (m) => m.updateViewsBlock(BLOCK, { folder: 'Main' }),
  },
  {
    model: 'blocks',
    args: ['add-views-block-style', '--block', BLOCK_JSON, '--rule', '{"kind":"style","targets":"app.api","style":{"color":"amber"}}'],
    mutation: { op: 'addViewsBlockStyle', block: BLOCK, rule: { kind: 'style', targets: 'app.api', style: { color: 'amber' } } },
    call: (m) => m.addViewsBlockStyle(BLOCK, { kind: 'style', targets: 'app.api', style: { color: 'amber' } }),
  },
  {
    model: 'blocks',
    args: ['add-views-block-style', '--block', BLOCK_JSON, '--rule', '{"kind":"style","targets":"app.api","style":{"color":"amber"}}', '--before', '{"index":0}'],
    mutation: { op: 'addViewsBlockStyle', block: BLOCK, rule: { kind: 'style', targets: 'app.api', style: { color: 'amber' } }, before: { index: 0 } },
    call: (m) => m.addViewsBlockStyle(BLOCK, { kind: 'style', targets: 'app.api', style: { color: 'amber' } }, { before: { index: 0 } }),
  },
  {
    model: 'blocks',
    args: ['update-views-block-style', '--block', BLOCK_JSON, '--address', '{"index":0}', '--patch', '{"kind":"style","style":{"color":"red"}}'],
    mutation: { op: 'updateViewsBlockStyle', block: BLOCK, address: { index: 0 }, patch: { kind: 'style', style: { color: 'red' } } },
    call: (m) => m.updateViewsBlockStyle(BLOCK, { index: 0 }, { kind: 'style', style: { color: 'red' } }),
  },
  {
    model: 'blocks',
    args: ['remove-views-block-style', '--block', BLOCK_JSON, '--address', '{"index":1,"text":"global style hot"}'],
    mutation: { op: 'removeViewsBlockStyle', block: BLOCK, address: { index: 1, text: 'global style hot' } },
    call: (m) => m.removeViewsBlockStyle(BLOCK, { index: 1, text: 'global style hot' }),
  },
  {
    model: 'blocks',
    args: ['add-global-predicate-group', '--name', 'pg', '--predicates', '[{"kind":"include","expression":"app"},{"kind":"exclude","expression":"app.api"}]'],
    mutation: { op: 'addGlobalPredicateGroup', name: 'pg', predicates: [{ kind: 'include', expression: 'app' }, { kind: 'exclude', expression: 'app.api' }] },
    call: (m) => m.addGlobalPredicateGroup('pg', [{ kind: 'include', expression: 'app' }, { kind: 'exclude', expression: 'app.api' }]),
  },
  {
    model: 'blocks',
    args: ['add-global-dynamic-predicate-group', '--name', 'dg', '--predicates', '[{"kind":"include","expression":"app"}]', '--file', 'model.c4'],
    mutation: { op: 'addGlobalDynamicPredicateGroup', name: 'dg', predicates: [{ kind: 'include', expression: 'app' }], file: 'model.c4' },
    call: (m) => m.addGlobalDynamicPredicateGroup('dg', [{ kind: 'include', expression: 'app' }], { file: 'model.c4' }),
  },
  {
    model: 'blocks',
    args: ['add-global-style', '--name', 'accent', '--targets', 'app.api', '--style', '{"color":"amber","shape":"cylinder"}', '--notation', 'Accent'],
    mutation: { op: 'addGlobalStyle', name: 'accent', targets: 'app.api', style: { color: 'amber', shape: 'cylinder' }, notation: 'Accent' },
    call: (m) => m.addGlobalStyle('accent', { targets: 'app.api', style: { color: 'amber', shape: 'cylinder' }, notation: 'Accent' }),
  },
  {
    model: 'blocks',
    args: ['add-global-style-group', '--name', 'sg', '--styles', '[{"kind":"style","targets":"app","style":{"opacity":"50%"}}]'],
    mutation: { op: 'addGlobalStyleGroup', name: 'sg', styles: [{ kind: 'style', targets: 'app', style: { opacity: '50%' } }] },
    call: (m) => m.addGlobalStyleGroup('sg', [{ kind: 'style', targets: 'app', style: { opacity: '50%' } }]),
  },
  {
    model: 'twice',
    args: ['add-global-predicate-group', '--name', 'pg', '--predicates', '[{"kind":"include","expression":"app"}]', '--file', 'ext.c4'],
    mutation: { op: 'addGlobalPredicateGroup', name: 'pg', predicates: [{ kind: 'include', expression: 'app' }], file: 'ext.c4' },
    call: (m) => m.addGlobalPredicateGroup('pg', [{ kind: 'include', expression: 'app' }], { file: 'ext.c4' }),
  },
  {
    model: 'twice',
    args: ['add-global-dynamic-predicate-group', '--name', 'dg', '--predicates', '[{"kind":"include","expression":"app"}]', '--file', 'ext.c4'],
    mutation: { op: 'addGlobalDynamicPredicateGroup', name: 'dg', predicates: [{ kind: 'include', expression: 'app' }], file: 'ext.c4' },
    call: (m) => m.addGlobalDynamicPredicateGroup('dg', [{ kind: 'include', expression: 'app' }], { file: 'ext.c4' }),
  },
  {
    model: 'twice',
    args: ['add-global-style', '--name', 'accent', '--targets', 'app', '--file', 'ext.c4'],
    mutation: { op: 'addGlobalStyle', name: 'accent', targets: 'app', file: 'ext.c4' },
    call: (m) => m.addGlobalStyle('accent', { targets: 'app' }, { file: 'ext.c4' }),
  },
  {
    model: 'twice',
    args: ['add-global-style-group', '--name', 'sg', '--styles', '[{"kind":"style","targets":"app","style":{"opacity":"50%"}}]', '--file', 'ext.c4'],
    mutation: { op: 'addGlobalStyleGroup', name: 'sg', styles: [{ kind: 'style', targets: 'app', style: { opacity: '50%' } }], file: 'ext.c4' },
    call: (m) => m.addGlobalStyleGroup('sg', [{ kind: 'style', targets: 'app', style: { opacity: '50%' } }], { file: 'ext.c4' }),
  },
  {
    model: 'groups',
    args: ['update-global-style', '--name', 'hot', '--patch', '{"style":{"color":"red","shape":"cylinder"},"notation":"Hot"}'],
    mutation: { op: 'updateGlobalStyle', name: 'hot', patch: { style: { color: 'red', shape: 'cylinder' }, notation: 'Hot' } },
    call: (m) => m.updateGlobalStyle('hot', { style: { color: 'red', shape: 'cylinder' }, notation: 'Hot' }),
  },
  {
    model: 'groups',
    args: ['add-global-rule', '--type', 'styleGroup', '--name', 'sg', '--rule', '{"kind":"style","targets":"app.db","style":{"color":"green"}}'],
    mutation: { op: 'addGlobalRule', type: 'styleGroup', name: 'sg', rule: { kind: 'style', targets: 'app.db', style: { color: 'green' } } },
    call: (m) => m.addGlobalRule('styleGroup', 'sg', { kind: 'style', targets: 'app.db', style: { color: 'green' } }),
  },
  {
    model: 'groups',
    args: ['add-global-rule', '--type', 'predicateGroup', '--name', 'pg', '--rule', '{"kind":"include","expression":"app"}', '--before', '{"index":0}'],
    mutation: { op: 'addGlobalRule', type: 'predicateGroup', name: 'pg', rule: { kind: 'include', expression: 'app' }, before: { index: 0 } },
    call: (m) => m.addGlobalRule('predicateGroup', 'pg', { kind: 'include', expression: 'app' }, { before: { index: 0 } }),
  },
  {
    model: 'groups',
    args: ['update-global-rule', '--type', 'predicateGroup', '--name', 'pg', '--address', '{"index":1}', '--rule', '{"kind":"exclude","expression":"app.db"}'],
    mutation: { op: 'updateGlobalRule', type: 'predicateGroup', name: 'pg', address: { index: 1 }, rule: { kind: 'exclude', expression: 'app.db' } },
    call: (m) => m.updateGlobalRule('predicateGroup', 'pg', { index: 1 }, { kind: 'exclude', expression: 'app.db' }),
  },
  {
    model: 'groups',
    args: ['remove-global-rule', '--type', 'predicateGroup', '--name', 'pg', '--address', '{"index":0,"text":"include app.api"}'],
    mutation: { op: 'removeGlobalRule', type: 'predicateGroup', name: 'pg', address: { index: 0, text: 'include app.api' } },
    call: (m) => m.removeGlobalRule('predicateGroup', 'pg', { index: 0, text: 'include app.api' }),
  },
  // lc4m-64 row 31: the item commands print `<op>: done` (no `output`: `apply` prints no line of its own).
  {
    model: 'items',
    args: ['add-view-rule-item', '--id', 'v', '--rule', '{"index":0}', '--item', 'cloud', '--before', '{"index":1,"text":"cloud.db"}'],
    mutation: { op: 'addViewRuleItem', id: 'v', rule: { index: 0 }, item: 'cloud', before: { index: 1, text: 'cloud.db' } },
    call: (m) => m.addViewRuleItem('v', { index: 0 }, 'cloud', { before: { index: 1, text: 'cloud.db' } }),
    expected: itemChange('view v of cloud {\n    include cloud.api, cloud.db', 'view v of cloud {\n    include cloud.api, cloud, cloud.db'),
  },
  {
    model: 'items',
    args: ['update-view-rule-item', '--id', 'v', '--address', '{"index":0,"item":{"index":1,"text":"cloud.db"}}', '--patch', '{"expression":"cloud.*","with":{"title":"Parts"}}'],
    mutation: { op: 'updateViewRuleItem', id: 'v', address: { index: 0, item: { index: 1, text: 'cloud.db' } }, patch: { expression: 'cloud.*', with: { title: 'Parts' } } },
    call: (m) => m.updateViewRuleItem('v', { index: 0, item: { index: 1, text: 'cloud.db' } }, { expression: 'cloud.*', with: { title: 'Parts' } }),
    expected: itemChange('view v of cloud {\n    include cloud.api, cloud.db', "view v of cloud {\n    include cloud.api, cloud.* with { title 'Parts' }"),
  },
  {
    model: 'items',
    args: ['remove-view-rule-item', '--id', 'v', '--address', '{"index":0,"item":{"index":0,"text":"cloud.api"}}'],
    mutation: { op: 'removeViewRuleItem', id: 'v', address: { index: 0, item: { index: 0, text: 'cloud.api' } } },
    call: (m) => m.removeViewRuleItem('v', { index: 0, item: { index: 0, text: 'cloud.api' } }),
    expected: itemChange('view v of cloud {\n    include cloud.api, cloud.db', 'view v of cloud {\n    include cloud.db'),
  },
  {
    model: 'items',
    args: ['add-global-rule-item', '--type', 'predicateGroup', '--name', 'pg', '--rule', '{"index":0,"text":"include cloud.api, cloud.db"}', '--item', 'cloud'],
    mutation: { op: 'addGlobalRuleItem', type: 'predicateGroup', name: 'pg', rule: { index: 0, text: 'include cloud.api, cloud.db' }, item: 'cloud' },
    call: (m) => m.addGlobalRuleItem('predicateGroup', 'pg', { index: 0, text: 'include cloud.api, cloud.db' }, 'cloud'),
    expected: itemChange('predicateGroup pg {\n    include cloud.api, cloud.db', 'predicateGroup pg {\n    include cloud.api, cloud.db, cloud'),
  },
  {
    model: 'items',
    args: ['update-global-rule-item', '--type', 'dynamicPredicateGroup', '--name', 'dg', '--address', '{"index":0,"item":{"index":0}}', '--patch', '{"expression":"cloud"}'],
    mutation: { op: 'updateGlobalRuleItem', type: 'dynamicPredicateGroup', name: 'dg', address: { index: 0, item: { index: 0 } }, patch: { expression: 'cloud' } },
    call: (m) => m.updateGlobalRuleItem('dynamicPredicateGroup', 'dg', { index: 0, item: { index: 0 } }, { expression: 'cloud' }),
    expected: itemChange('dynamicPredicateGroup dg {\n    include cloud.api, cloud.db', 'dynamicPredicateGroup dg {\n    include cloud, cloud.db'),
  },
  {
    model: 'items',
    args: ['remove-global-rule-item', '--type', 'predicateGroup', '--name', 'pg', '--address', '{"index":0,"item":{"index":1,"text":"cloud.db"}}'],
    mutation: { op: 'removeGlobalRuleItem', type: 'predicateGroup', name: 'pg', address: { index: 0, item: { index: 1, text: 'cloud.db' } } },
    call: (m) => m.removeGlobalRuleItem('predicateGroup', 'pg', { index: 0, item: { index: 1, text: 'cloud.db' } }),
    expected: itemChange('predicateGroup pg {\n    include cloud.api, cloud.db', 'predicateGroup pg {\n    include cloud.api'),
  },
  // lc4m-64 row 43: the target commands print `<op>: done` (no `output`: `apply` prints no line of its own).
  {
    model: 'targets',
    args: ['add-view-rule-target', '--id', 'v', '--rule', '{"index":1}', '--target', 'cloud', '--before', '{"index":1,"text":"cloud.db"}'],
    mutation: { op: 'addViewRuleTarget', id: 'v', rule: { index: 1 }, target: 'cloud', before: { index: 1, text: 'cloud.db' } },
    call: (m) => m.addViewRuleTarget('v', { index: 1 }, 'cloud', { before: { index: 1, text: 'cloud.db' } }),
    expected: itemChange('style cloud.api, cloud.db {\n      color blue', 'style cloud.api, cloud, cloud.db {\n      color blue'),
  },
  {
    model: 'targets',
    args: ['update-view-rule-target', '--id', 'v', '--address', '{"index":1,"target":{"index":1,"text":"cloud.db"}}', '--target', 'cloud.*'],
    mutation: { op: 'updateViewRuleTarget', id: 'v', address: { index: 1, target: { index: 1, text: 'cloud.db' } }, target: 'cloud.*' },
    call: (m) => m.updateViewRuleTarget('v', { index: 1, target: { index: 1, text: 'cloud.db' } }, 'cloud.*'),
    expected: itemChange('style cloud.api, cloud.db {\n      color blue', 'style cloud.api, cloud.* {\n      color blue'),
  },
  {
    model: 'targets',
    args: ['remove-view-rule-target', '--id', 'v', '--address', '{"index":1,"target":{"index":0,"text":"cloud.api"}}'],
    mutation: { op: 'removeViewRuleTarget', id: 'v', address: { index: 1, target: { index: 0, text: 'cloud.api' } } },
    call: (m) => m.removeViewRuleTarget('v', { index: 1, target: { index: 0, text: 'cloud.api' } }),
    expected: itemChange('style cloud.api, cloud.db {\n      color blue', 'style cloud.db {\n      color blue'),
  },
  {
    model: 'targets',
    args: ['add-views-block-style-target', '--block', '{"file":"model.c4","index":0}', '--style', '{"index":0}', '--target', 'cloud'],
    mutation: { op: 'addViewsBlockStyleTarget', block: { file: 'model.c4', index: 0 }, style: { index: 0 }, target: 'cloud' },
    call: (m) => m.addViewsBlockStyleTarget({ file: 'model.c4', index: 0 }, { index: 0 }, 'cloud'),
    expected: itemChange('style cloud.api, cloud.db {\n    color amber', 'style cloud.api, cloud.db, cloud {\n    color amber'),
  },
  {
    model: 'targets',
    args: ['update-views-block-style-target', '--block', '{"file":"model.c4","index":0}', '--address', '{"index":0,"target":{"index":0}}', '--target', 'cloud'],
    mutation: { op: 'updateViewsBlockStyleTarget', block: { file: 'model.c4', index: 0 }, address: { index: 0, target: { index: 0 } }, target: 'cloud' },
    call: (m) => m.updateViewsBlockStyleTarget({ file: 'model.c4', index: 0 }, { index: 0, target: { index: 0 } }, 'cloud'),
    expected: itemChange('style cloud.api, cloud.db {\n    color amber', 'style cloud, cloud.db {\n    color amber'),
  },
  {
    model: 'targets',
    args: ['remove-views-block-style-target', '--block', '{"file":"model.c4","index":0}', '--address', '{"index":0,"target":{"index":1,"text":"cloud.db"}}'],
    mutation: { op: 'removeViewsBlockStyleTarget', block: { file: 'model.c4', index: 0 }, address: { index: 0, target: { index: 1, text: 'cloud.db' } } },
    call: (m) => m.removeViewsBlockStyleTarget({ file: 'model.c4', index: 0 }, { index: 0, target: { index: 1, text: 'cloud.db' } }),
    expected: itemChange('style cloud.api, cloud.db {\n    color amber', 'style cloud.api {\n    color amber'),
  },
  {
    model: 'targets',
    args: ['add-global-target', '--type', 'style', '--name', 'gs', '--at', '{}', '--target', 'cloud'],
    mutation: { op: 'addGlobalTarget', type: 'style', name: 'gs', at: {}, target: 'cloud' },
    call: (m) => m.addGlobalTarget('style', 'gs', {}, 'cloud'),
    expected: itemChange('style gs cloud.api, cloud.db {', 'style gs cloud.api, cloud.db, cloud {'),
  },
  {
    model: 'targets',
    args: ['update-global-target', '--type', 'styleGroup', '--name', 'sg', '--address', '{"index":1,"target":{"index":0}}', '--target', 'cloud'],
    mutation: { op: 'updateGlobalTarget', type: 'styleGroup', name: 'sg', address: { index: 1, target: { index: 0 } }, target: 'cloud' },
    call: (m) => m.updateGlobalTarget('styleGroup', 'sg', { index: 1, target: { index: 0 } }, 'cloud'),
    expected: itemChange('style cloud.api, cloud.db {\n      color green', 'style cloud, cloud.db {\n      color green'),
  },
  {
    model: 'targets',
    args: ['remove-global-target', '--type', 'style', '--name', 'gs', '--address', '{"target":{"index":1}}'],
    mutation: { op: 'removeGlobalTarget', type: 'style', name: 'gs', address: { target: { index: 1 } } },
    call: (m) => m.removeGlobalTarget('style', 'gs', { target: { index: 1 } }),
    expected: itemChange('style gs cloud.api, cloud.db {', 'style gs cloud.api {'),
  },
  {
    model: 'groups',
    args: ['rename-global', '--type', 'predicateGroup', '--name', 'pg', '--new-name', 'main'],
    mutation: { op: 'renameGlobal', type: 'predicateGroup', name: 'pg', newName: 'main' },
    call: (m) => m.renameGlobal('predicateGroup', 'pg', 'main'),
  },
  {
    model: 'groups',
    args: ['remove-global', '--type', 'style', '--name', 'hot', '--cascade'],
    mutation: { op: 'removeGlobal', type: 'style', name: 'hot', cascade: true },
    output: ["  removeGlobal: removed the style 'hot'", '  removeGlobal: cascade removed model.c4:28:18 (global-reference)'],
    call: (m) => m.removeGlobal('style', 'hot', { cascade: true }),
  },
  {
    model: 'flows',
    args: ['remove-view', '--id', 'delivery', '--cascade'],
    mutation: { op: 'removeView', id: 'delivery', cascade: true },
    output: ["  removeView: removed 'delivery'", '  removeView: cascade removed flows.c4:28:18 (navigate-to), flows.c4:79:18 (navigate-to)'],
    call: (m) => m.removeView('delivery', { cascade: true }),
  },
  {
    // lc4m-59 R028: the declaration and both `navigateTo delivery` (flows.c4:28 and :79) are rewritten.
    model: 'flows',
    args: ['rename-view', '--id', 'delivery', '--new-id', 'shipping'],
    mutation: { op: 'renameView', id: 'delivery', newId: 'shipping' },
    output: ["  renameView: renamed 'delivery' to 'shipping'"],
    call: (m) => m.renameView('delivery', 'shipping'),
    expected: {
      file: 'flows.c4',
      edit: (source) => source.replaceAll('navigateTo delivery\n', 'navigateTo shipping\n').replace('dynamic view delivery {', 'dynamic view shipping {'),
      result: { changedFiles: ['flows.c4'] },
    },
  },
  {
    // lc4m-59 R040: `landing` leaves the 'Platform' block of platform.c4 for a new 'Platform' block at the end of flows.c4.
    model: 'flows',
    args: ['move-view', '--id', 'landing', '--file', 'flows.c4'],
    mutation: { op: 'moveView', id: 'landing', file: 'flows.c4' },
    call: (m) => m.moveView('landing', { file: 'flows.c4' }),
  },
  {
    model: 'flows',
    args: ['add-view-step', '--id', 'delivery', '--step', '{"source":"mailer","target":"portal.worker","title":"bounces"}', '--path', '[2]'],
    mutation: { op: 'addViewStep', id: 'delivery', step: { source: 'mailer', target: 'portal.worker', title: 'bounces' }, path: [2] },
    call: (m) => m.addViewStep('delivery', { source: 'mailer', target: 'portal.worker', title: 'bounces' }, { path: [2] }),
  },
  {
    model: 'flows',
    args: ['update-view-step', '--id', 'delivery', '--address', '{"path":[0]}', '--patch', '{"title":"pulls"}'],
    mutation: { op: 'updateViewStep', id: 'delivery', address: { path: [0] }, patch: { title: 'pulls' } },
    call: (m) => m.updateViewStep('delivery', { path: [0] }, { title: 'pulls' }),
  },
  {
    model: 'flows',
    args: ['move-view-step', '--id', 'delivery', '--from', '{"path":[1]}', '--to', '[0]'],
    mutation: { op: 'moveViewStep', id: 'delivery', from: { path: [1] }, to: [0] },
    call: (m) => m.moveViewStep('delivery', { path: [1] }, [0]),
  },
  {
    model: 'flows',
    args: ['remove-view-step', '--id', 'delivery', '--address', '{"path":[1]}'],
    mutation: { op: 'removeViewStep', id: 'delivery', address: { path: [1] } },
    call: (m) => m.removeViewStep('delivery', { path: [1] }),
  },
  {
    model: 'flows',
    args: ['add-view-parallel', '--id', 'delivery', '--statements', '[[0],[1]]'],
    mutation: { op: 'addViewParallel', id: 'delivery', statements: [[0], [1]] },
    call: (m) => m.addViewParallel('delivery', { statements: [[0], [1]] }),
  },
  {
    model: 'flows',
    args: ['add-view-parallel', '--id', 'delivery', '--path', '[2]', '--steps', '[{"source":"portal.jobs","target":"mailer"},{"source":"mailer","target":"portal.jobs"}]'],
    mutation: {
      op: 'addViewParallel', id: 'delivery', path: [2],
      steps: [{ source: 'portal.jobs', target: 'mailer' }, { source: 'mailer', target: 'portal.jobs' }],
    },
    call: (m) =>
      m.addViewParallel('delivery', { path: [2], steps: [{ source: 'portal.jobs', target: 'mailer' }, { source: 'mailer', target: 'portal.jobs' }] }),
  },
];

/** The five commands that keep their own interface (US-2), not generated from a case of this table. */
const KEPT_COMMANDS = ['add-element', 'add-relationship', 'update-element', 'remove-element', 'remove-relationship'];

/** The spec's command name of an operation: its kebab-case form (`addView` → `add-view`). */
function kebab(name: string): string {
  return name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

/** The flags of a case's arguments (the tokens naming a flag). */
function flagsOf(args: readonly string[]): string[] {
  return args.slice(1).filter((token) => token.startsWith('--'));
}

/** Label of a case in test names. */
function label(c: Case): string {
  if (FLOW_CASES.includes(c)) return c.args.join(' ');
  return flagsOf(c.args).length > 0 ? `${c.args[0]} ${flagsOf(c.args).join(' ')}` : c.args[0];
}

const memo = new Map<string, Promise<Run & { files: Record<string, string> }>>();

/** One run per case and kind, shared by the tests of rows 8 and 9; a case is keyed by its whole arguments (two cases may share a label). */
function once(key: string, start: () => Promise<Run & { files: Record<string, string> }>): Promise<Run & { files: Record<string, string> }> {
  let pending = memo.get(key);
  if (!pending) {
    pending = start();
    memo.set(key, pending);
  }
  return pending;
}

const applyOf = (c: Case) => once(`apply ${JSON.stringify(c.args)}`, () => runApply(c.model, c.mutation));
const commandOf = (c: Case) => once(`command ${JSON.stringify(c.args)}`, () => runCommand(c.model, c.args));

// ---------------------------------------------------------------------------
// Row 8: success equals apply
// ---------------------------------------------------------------------------

describe('row 8: each generated command writes what apply writes for the same mutation', SLOW, () => {
  it('TC-051 the case table covers exactly the legacy generated commands', async () => {
    const help = await run(['--help']);
    expect(help.code).toBe(0);
    const commands = help.stdout
      .slice(help.stdout.indexOf('Commands:'))
      .split('\n')
      .map((line) => /^ {2}([a-z][a-z-]*)/.exec(line)?.[1])
      .filter((name): name is string => name !== undefined);
    const separatelyTested = ['rename-deployment-node', 'move-deployment-node', 'rename-deployment-instance', 'move-deployment-instance'];
    const generated = commands.filter(
      (name) => !KEPT_COMMANDS.includes(name) && !/^(get|list)-/.test(name) && !['validate', 'apply', 'help'].includes(name) &&
        !separatelyTested.includes(name),
    );
    expect(new Set(CASES.map((c) => c.args[0]))).toEqual(new Set(generated));

    for (const c of CASES) expect(c.args[0], c.mutation.op).toBe(kebab(c.mutation.op));
  });

  it.each(CASES.map((c) => [label(c), c] as const))('%s', async (_, c) => {
    const apply = await applyOf(c);
    expect(apply.stderr).toBe('');
    expect(apply.code).toBe(0);
    expect(applyLines(apply.stdout)).toEqual(c.output ?? []);
    const command = await commandOf(c);
    expect(command.stderr).toBe('');
    expect(command.code).toBe(0);
    expect(command.files).not.toEqual(modelFiles(c.model));
    expect(command.files).toEqual(apply.files);
    if (c.expected) {
      const before = modelFiles(c.model);
      const expected = { ...before, [c.expected.file]: c.expected.edit(before[c.expected.file]!) };
      expect(command.files).toEqual(expected);
      if (c.expected.view && c.expected.steps) {
        const { view, steps } = c.expected;
        for (const result of [command, apply]) {
          expect(LikeC4Mutator.fromFiles(result.files).getView(view)).toMatchObject({ type: 'dynamic', steps });
        }
        expect(apply.stdout).toBe([...(c.output ?? []), 'Applied 1 mutation(s) successfully', ''].join('\n'));
      }
    }
    if (transportModels.includes(c.model)) {
      for (const result of [command, apply]) {
        await expectValidLikeC4(dslSources(result.files), { configuredProjects: transportProjects });
      }
    } else {
      await expectValidLikeC4(command.files);
    }
  });
});

describe('Generated command coverage and palette operations', () => {
  const declarationChoices = "'name-first' (default) or 'kind-first'";
  it.each([
    ['add-tag', ['--name <text>', '--file <text>', '--color <text>'], []],
    ['update-tag', ['--name <text>', '--color <text>', '--unset-color'], []],
    ['add-color', ['--name <text>', '--value <text>', '--file <text>'], []],
    ['update-color', ['--name <text>', '--value <text>'], []],
    ['remove-color', ['--name <text>'], []],
    ['add-element', ['--id <text>', '--kind <text>', '--declaration-form <text>'], [
      ['--declaration-form <text>', declarationChoices],
      ['--kind <text>', 'Element kind'],
      ['--links <json>', 'Field links of addElement'],
    ]],
    ['add-deployment-node', ['--name <text>', '--kind <text>', '--declaration-form <text>'], [
      ['--declaration-form <text>', declarationChoices],
      ['--kind <text>', 'Field kind of addDeploymentNode'],
    ]],
    ['update-element', ['--kind <text>', '--declaration-form <text>', '--text-placement <json>', '--unset-title'], []],
    ['update-deployment-node', ['--declaration-form <text>', '--unset-summary'], []],
  ] as const)('lists the fields of %s in help', async (command, flags, descriptions) => {
    const result = await run([command, '--help']);
    expect([result.code, result.stderr]).toEqual([0, '']);
    for (const flag of flags) expect(result.stdout).toContain(flag);
    const options = result.stdout.split(/\n(?=[ \t]+--)/);
    for (const [flag, description] of descriptions) {
      const option = options.find(text => text.trimStart().startsWith(flag));
      expect(option?.replace(/\s+/g, ' ')).toContain(description);
    }
    expect(result.stdout.includes('--unset-color')).toBe(command === 'update-tag');
    expect(result.stdout).not.toContain('--unset-value');
    expect(result.stdout).not.toContain('--name-text');
  });

  it('rejects a tagged name flag without editing the palette', async () => {
    const result = await runCommand('palette', ['add-color', '--name', 'ink', '--value', '#abc', '--name-text', '{"txt":"other"}']);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('--name-text');
    expect(result.stdout).toBe('');
    expect(result.files).toEqual(modelFiles('palette'));
  });

  it('reports tag reference locations when removing a used palette color', async () => {
    const model = 'paletteReferences';
    const command = await runCommand(model, ['remove-color', '--name', 'accent']);
    const apply = await runApply(model, { op: 'removeColor', name: 'accent' });
    expect(command.stderr).toContain('--name:');
    expect(apply.stderr).toContain('mutations[0].name:');
    for (const result of [command, apply]) {
      expect([result.code, result.stdout]).toEqual([1, '']);
      expect(result.stderr.split(/[\s,]+/)).toEqual(expect.arrayContaining(['palette.c4:2:20', 'palette.c4:4:21']));
      expect(result.files).toEqual(modelFiles(model));
    }
  });

  it('requires one of the tag color flags', async () => {
    for (const flags of [[], ['--color', 'blue', '--unset-color']]) {
      const command = await runCommand('palette', ['update-tag', '--name', 'live', ...flags]);
      expect(command.code).toBe(1);
      expect(command.stderr).toContain('Error: --color:');
      expect(command.files).toEqual(modelFiles('palette'));
    }
  });

  it.each([
    [{ op: 'addTag', name: 'newTag', color: null }, 'color'],
    [{ op: 'addColor', name: 'ink', value: null }, 'value'],
    [{ op: 'updateColor', name: 'accent', value: null }, 'value'],
    [{ op: 'updateTag', name: 'live' }, 'color'],
    [{ op: 'removeColor', name: 'accent', file: 'palette.c4' }, 'file'],
  ] as const)('rejects the invalid palette input %j in apply', async (mutation, field) => {
    const result = await runApply('palette', mutation);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(`mutations[0].${field}:`);
    expect(result.files).toEqual(modelFiles('palette'));
  });
});

async function changedWrite(args: readonly string[], mutation: Mutation, write: (m: LikeC4Mutator) => unknown) {
  const [command, apply] = await Promise.all([runCommand('contract', args), runApply('contract', mutation)]);
  expect([command.code, command.stderr, apply.code, apply.stderr]).toEqual([0, '', 0, '']);
  const direct = LikeC4Mutator.fromFiles(modelFiles('contract'));
  write(direct);
  expect(command.files).toEqual(apply.files);
  expect(command.files).toEqual(direct.serialize());
  expect(command.files).not.toEqual(modelFiles('contract'));
  const source = command.files['model.c4']!;
  const parsed = new C4Parser().parse(source);
  expect(parsed.errors).toEqual([]);
  const computed = await buildLikeC4Model(command.files);
  expect(computed.errors).toEqual([]);
  return { files: command.files, source, ast: parsed.ast, computed };
}

const changedLegend = { md: 'Legend\nDetails' } as const;
const fixedStyle = { sizing: 'fixed' } as const;

describe('Deployment relationship tagged title after a block comment', SLOW, () => {
  const source = { id: 'prod' };
  const target = { id: 'standby' };
  const title = { md: 'First\nSecond' };
  const flags = ['update-deployment-relationship', '--source', JSON.stringify(source), '--target', JSON.stringify(target)];
  const mutation = { op: 'updateDeploymentRelationship', source, target, matchTitle: 'Before', title };

  it('preserves comments and accepts the tagged title through apply and the command', async () => {
    const model = 'commentedDeployment';
    await expectValidLikeC4(modelFiles(model));
    const [apply, command] = await Promise.all([
      runApply(model, mutation),
      runCommand(model, [...flags, '--match-title', 'Before', '--title-text', JSON.stringify(title)]),
    ]);
    expect({ apply: [apply.code, apply.stderr], command: [command.code, command.stderr] }).toEqual({
      apply: [0, ''], command: [0, ''],
    });
    expect(command.files).toEqual(apply.files);
    const output = command.files['model.c4']!;
    expect(output).toContain('    /* Deployment title comment.\n  \u00a0*/ title ');
    expect(output).toContain('// Keep this comment too.\n  }\n}\n');
    expect(output.match(/\u00a0/g)).toHaveLength(1);
    const { ast, errors } = new C4Parser().parse(output);
    expect(errors).toEqual([]);
    expectMarkdown(ast, 'RelationStringProperty', 'title', 'Second');
    expect((await buildLikeC4Model(command.files)).deployments.relations[0]?.title).toBe('First\nSecond');
    expect(LikeC4Mutator.fromFiles(command.files).listDeploymentRelationships()[0]?.title).toBe('First\nSecond');
  });

  it.each([
    { patch: { matchTitle: title }, field: 'matchTitle' },
    { patch: { matchKind: 1 }, field: 'matchKind' },
    { patch: { source: null }, field: 'source' },
    { patch: { source: { id: 1 } }, field: 'source.id' },
    { patch: { target: { id: 'standby', element: 1 } }, field: 'target.element' },
  ] as const)('rejects a malformed batch selector on $field without writing', async ({ patch, field }) => {
    const model = 'commentedDeployment';
    const result = await runApply(model, { ...mutation, ...patch });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(`mutations[0].${field}:`);
    expect(result.stdout).toBe('');
    expect(result.files).toEqual(modelFiles(model));
  });
});

function writtenProperties(ast: AstNode, type: string, key: string): AstNode[] {
  return AstUtils.streamAst(ast).filter((node) => node.$type === type && 'key' in node && node.key === key).toArray();
}

function expectMarkdown(ast: AstNode, type: string, key: string, text: string): void {
  expect(writtenProperties(ast, type, key)).toContainEqual(expect.objectContaining({
    value: expect.objectContaining({ markdown: expect.stringContaining(text) }),
  }));
}

describe('Changed generated operation fields and nested JSON', SLOW, () => {
  it.each(['element', 'deploymentNode'] as const)('kind creation and update use tagged text and style for %s', async (type) => {
    const opts = { title: { md: 'Service title' }, description: changedLegend, notation: changedLegend, style: fixedStyle };
    const created = await changedWrite(['add-kind', '--type', type, '--name', 'extraKind', '--title-text', JSON.stringify(opts.title),
      '--description-text', JSON.stringify(opts.description), '--notation-text', JSON.stringify(opts.notation), '--style', JSON.stringify(opts.style)],
    { op: 'addKind', type, name: 'extraKind', ...opts }, (m) => m.addKind(type, 'extraKind', opts));
    expectMarkdown(created.ast, 'SpecificationElementStringProperty', 'title', 'Service title');
    expectMarkdown(created.ast, 'SpecificationElementStringProperty', 'notation', 'Legend');
    const actual = type === 'element' ? created.computed.specification.elements.extraKind : created.computed.deployments.specification.extraKind;
    expect(actual).toMatchObject({ notation: 'Legend\nDetails', style: { sizing: 'fixed' } });
    const name = type === 'element' ? 'service' : 'vm';
    const patch = { style: { sizing: 'fixed', color: null }, notation: changedLegend } as const;
    const updated = await changedWrite(['update-kind', '--type', type, '--name', name, '--notation-text', JSON.stringify(changedLegend), '--style', JSON.stringify(patch.style)],
      { op: 'updateKind', type, name, ...patch }, (m) => m.updateKind(type, name, patch));
    const definition = type === 'element' ? updated.computed.specification.elements[name] : updated.computed.deployments.specification[name];
    expectMarkdown(updated.ast, 'SpecificationElementStringProperty', 'notation', 'Legend');
    expect(writtenProperties(updated.ast, 'SizingProperty', 'sizing')).toContainEqual(expect.objectContaining({ value: 'fixed' }));
    expect(definition).toMatchObject({ notation: 'Legend\nDetails', style: { sizing: 'fixed' } });
  });

  it('creates a relationship kind with direct style and multiple true', async () => {
    const opts = { style: { line: 'dotted' }, notation: changedLegend, multiple: true };
    const result = await changedWrite(['add-kind', '--type', 'relationship', '--name', 'reads', '--multiple', 'true',
      '--notation-text', JSON.stringify(changedLegend), '--style', JSON.stringify(opts.style)],
    { op: 'addKind', type: 'relationship', name: 'reads', ...opts }, (m) => m.addKind('relationship', 'reads', opts));
    expectMarkdown(result.ast, 'SpecificationRelationshipStringProperty', 'notation', 'Legend');
    expect(writtenProperties(result.ast, 'LineProperty', 'line')).toContainEqual(expect.objectContaining({ value: 'dotted' }));
    expect(result.computed.specification.relationships.reads).toMatchObject({ notation: 'Legend\nDetails', style: { multiple: true, line: 'dotted' } });
  });

  it.each([
    { flags: ['--multiple', 'false'], multiple: false },
    { flags: ['--unset-multiple'], multiple: null },
  ])('updates relationship multiple to $multiple while clearing direct style and notation', async ({ flags, multiple }) => {
    const patch = { multiple, style: { line: null }, notation: null };
    const result = await changedWrite(['update-kind', '--type', 'relationship', '--name', 'calls', ...flags, '--style', '{"line":null}', '--unset-notation'],
      { op: 'updateKind', type: 'relationship', name: 'calls', ...patch }, (m) => m.updateKind('relationship', 'calls', patch));
    const kind = result.computed.specification.relationships.calls;
    expect(kind?.style?.multiple).toBe(multiple ?? undefined);
    expect(kind?.style?.line).toBeUndefined();
    expect(kind?.notation).toBeUndefined();
    const flagsInAst = writtenProperties(result.ast, 'MultipleProperty', 'multiple');
    expect(flagsInAst).toEqual(multiple === null ? [] : [expect.objectContaining({ value: false })]);
  });

  it.each([
    ['add-view', { op: 'addView', id: 'overview', type: 'element', title: { md: 'New view' }, description: changedLegend }, 'overview'],
    ['update-view', { op: 'updateView', id: 'board', title: { md: 'New view' }, description: changedLegend }, 'board'],
  ] as const)('routes %s title and description to the view body', async (command, mutation, id) => {
    const args = [command, '--id', id, '--title-text', '{"md":"New view"}', '--description-text', JSON.stringify(changedLegend)];
    if (mutation.op === 'addView') args.push('--type', 'element');
    const result = await changedWrite(args, mutation, (m) => mutation.op === 'addView'
      ? m.addView({ id, type: 'element', title: mutation.title, description: mutation.description })
      : m.updateView(id, { title: mutation.title, description: mutation.description }));
    expect(result.computed.views[id]?.title).toBe('New view');
    expect(result.computed.viewDescriptions[id]).toEqual({ md: 'Legend\nDetails' });
    expectMarkdown(result.ast, 'ViewStringProperty', 'title', 'New view');
    expectMarkdown(result.ast, 'ViewStringProperty', 'description', 'Legend');
  });

  const styleRule = { kind: 'style', targets: 'app', style: fixedStyle, notation: changedLegend } as const;
  const stylePatch = { kind: 'style', style: fixedStyle, notation: changedLegend } as const;
  const block = { file: 'model.c4', index: 0 };
  const first = { index: 0 };
  const boardStyle = { index: 1 };
  const ruleFlag = ['--rule', JSON.stringify(styleRule)];
  const patchFlag = ['--patch', JSON.stringify(stylePatch)];
  const blockFlag = ['--block', JSON.stringify(block)];
  const addressFlag = (address: { index: number }) => ['--address', JSON.stringify(address)];
  const ruleCases: Array<[string[], Mutation, (m: LikeC4Mutator) => unknown]> = [
    [['add-view-rule', '--id', 'board', ...ruleFlag], { op: 'addViewRule', id: 'board', rule: styleRule },
      (m) => m.addViewRule('board', styleRule)],
    [['replace-view-rule', '--id', 'board', ...addressFlag(boardStyle), ...ruleFlag], { op: 'replaceViewRule', id: 'board', address: boardStyle, rule: styleRule },
      (m) => m.replaceViewRule('board', boardStyle, styleRule)],
    [['update-view-rule', '--id', 'board', ...addressFlag(boardStyle), ...patchFlag], { op: 'updateViewRule', id: 'board', address: boardStyle, patch: stylePatch },
      (m) => m.updateViewRule('board', boardStyle, stylePatch)],
    [['add-views-block-style', ...blockFlag, ...ruleFlag], { op: 'addViewsBlockStyle', block, rule: styleRule },
      (m) => m.addViewsBlockStyle(block, styleRule)],
    [['update-views-block-style', ...blockFlag, ...addressFlag(first), ...patchFlag], { op: 'updateViewsBlockStyle', block, address: first, patch: stylePatch },
      (m) => m.updateViewsBlockStyle(block, first, stylePatch)],
  ];
  it.each(ruleCases)('%j writes nested sizing and notation', async (args, mutation, call) => {
    const result = await changedWrite(args, mutation, call);
    expectMarkdown(result.ast, 'NotationProperty', 'notation', 'Legend');
    expect(writtenProperties(result.ast, 'SizingProperty', 'sizing')).toContainEqual(expect.objectContaining({ value: 'fixed' }));
    expect((await computedViews(result.files)).board?.nodeDetails.app).toMatchObject({ notation: 'Legend\nDetails', style: { sizing: 'fixed' } });
  });

  const globalRule = { ...styleRule, targets: 'db' };
  const globalPatch = { style: fixedStyle, notation: changedLegend };
  const globalCases: Array<[string[], Mutation, (m: LikeC4Mutator) => unknown, string]> = [
    [['add-global-style', '--name', 'newGlobal', '--targets', 'db', '--style', JSON.stringify(fixedStyle), '--notation-text', JSON.stringify(changedLegend)],
      { op: 'addGlobalStyle', name: 'newGlobal', targets: 'db', ...globalPatch }, (m) => m.addGlobalStyle('newGlobal', { targets: 'db', ...globalPatch }), 'newGlobal'],
    [['update-global-style', '--name', 'hot', '--patch', JSON.stringify(globalPatch)], { op: 'updateGlobalStyle', name: 'hot', patch: globalPatch },
      (m) => m.updateGlobalStyle('hot', globalPatch), 'hot'],
    [['add-global-style-group', '--name', 'newGroup', '--styles', JSON.stringify([globalRule])],
      { op: 'addGlobalStyleGroup', name: 'newGroup', styles: [globalRule] }, (m) => m.addGlobalStyleGroup('newGroup', [globalRule]), 'newGroup'],
    [['add-global-rule', '--type', 'styleGroup', '--name', 'groupStyles', '--rule', JSON.stringify(globalRule)],
      { op: 'addGlobalRule', type: 'styleGroup', name: 'groupStyles', rule: globalRule }, (m) => m.addGlobalRule('styleGroup', 'groupStyles', globalRule), 'groupStyles'],
    [['update-global-rule', '--type', 'styleGroup', '--name', 'groupStyles', ...addressFlag(first), '--rule', JSON.stringify(stylePatch)],
      { op: 'updateGlobalRule', type: 'styleGroup', name: 'groupStyles', address: first, rule: stylePatch },
      (m) => m.updateGlobalRule('styleGroup', 'groupStyles', first, stylePatch), 'groupStyles'],
  ];
  it.each(globalCases)('%j writes global sizing and notation', async (args, mutation, call, name) => {
    const result = await changedWrite(args, mutation, call);
    expectMarkdown(result.ast, 'NotationProperty', 'notation', 'Legend');
    expect(writtenProperties(result.ast, 'SizingProperty', 'sizing')).toContainEqual(expect.objectContaining({ value: 'fixed' }));
    const globals = await parsedGlobals(result.files);
    expect(globals.merged.styles[name]).toEqual(expect.arrayContaining([
      expect.objectContaining({ notation: 'Legend\nDetails', style: expect.objectContaining({ sizing: 'fixed' }) }),
    ]));
  });

  const step = { source: 'db', target: 'app', title: { md: 'Return step' }, notes: changedLegend };
  const stepPatch = { title: { md: 'Return step' }, notes: changedLegend };
  const companion = { source: 'app', target: 'db', title: 'Parallel companion' };
  const stepAddress = { path: [0] };
  const stepCases: Array<[string[], Mutation, (m: LikeC4Mutator) => unknown]> = [
    [['add-view-step', '--id', 'flow', '--step', JSON.stringify(step)], { op: 'addViewStep', id: 'flow', step }, (m) => m.addViewStep('flow', step)],
    [['update-view-step', '--id', 'flow', '--address', JSON.stringify(stepAddress), '--patch', JSON.stringify(stepPatch)],
      { op: 'updateViewStep', id: 'flow', address: stepAddress, patch: stepPatch }, (m) => m.updateViewStep('flow', stepAddress, stepPatch)],
    [['add-view-parallel', '--id', 'flow', '--steps', JSON.stringify([step, companion])],
      { op: 'addViewParallel', id: 'flow', steps: [step, companion] }, (m) => m.addViewParallel('flow', { steps: [step, companion] })],
  ];
  it.each(stepCases)('%j routes tagged step fields', async (args, mutation, call) => {
    const result = await changedWrite(args, mutation, call);
    expectMarkdown(result.ast, 'NotesProperty', 'notes', 'Legend');
    expectMarkdown(result.ast, 'RelationStringProperty', 'title', 'Return step');
    const found = (await computedViews(result.files)).flow?.steps.find((node) => node.title === 'Return step');
    expect(plainText(found?.notes)).toBe('Legend\nDetails');
    if (mutation.op === 'addViewParallel') expect(found?.parallel).toBeDefined();
  });

  it('updates a logical relationship through its tagged label flag', async () => {
    const label = { md: 'New relationship' };
    const result = await changedWrite(['update-relationship', '--source', 'app', '--target', 'db', '--label-text', JSON.stringify(label)],
      { op: 'updateRelationship', source: 'app', target: 'db', label }, (m) => m.updateRelationship({ source: 'app', target: 'db' }, { label }));
    expect(result.computed.relations[0]?.title).toBe('New relationship');
    expectMarkdown(result.ast, 'RelationStringProperty', 'title', 'New relationship');
  });

  it('keeps predicate text and sizing in the existing literal DSL option', async () => {
    const rule = { kind: 'include' as const, expression: "app with { notes '''**Rich notes**''' notation 'Predicate legend' sizing fixed }" };
    const result = await changedWrite(['add-view-rule', '--id', 'board', '--rule', JSON.stringify(rule)],
      { op: 'addViewRule', id: 'board', rule }, (m) => m.addViewRule('board', rule));
    expect(result.source).toContain("notes '''**Rich notes**'''");
    expectMarkdown(result.ast, 'NotesProperty', 'notes', '**Rich notes**');
    const view = LikeC4Mutator.fromFiles(result.files).getView('board');
    expect(view?.rules.at(-1)?.items?.[0]?.with).toMatchObject({ notes: { md: '**Rich notes**' }, notation: 'Predicate legend', style: { sizing: 'fixed' } });
    expect((await computedViews(result.files)).board?.nodeDetails.app?.style.sizing).toBe('fixed');
  });
});

describe('Alternative text and unset flags and field paths', SLOW, () => {
  it('uses the generated literal text, tagged object and unset paths', async () => {
    const text = '{"md":"literal"}';
    for (const [flags, title, expected] of [
      [['--title', text], text, text],
      [['--title-text', '{"md":"Chosen"}'], { md: 'Chosen' }, 'Chosen'],
    ] as const) {
      const result = await changedWrite(['update-view', '--id', 'board', ...flags], { op: 'updateView', id: 'board', title },
        (m) => m.updateView('board', { title }));
      expect(result.computed.views.board?.title).toBe(expected);
    }
    await expectSameAsApply('flows', ['update-view', '--id', 'landing', '--unset-title'], { op: 'updateView', id: 'landing', title: null });
  });

  it.each([
    ['title', 'New title', 'New title'],
    ['title-text', '{"md":"New title"}', { md: 'New title' }],
  ] as const)('names the supplied --%s when a kind update would detach a relationship extension', async (flag, value, title) => {
    const model = 'kindTitleConflict';
    const direct = LikeC4Mutator.fromFiles(modelFiles(model));
    expect(() => direct.updateKind('relationship', 'calls', { title }))
      .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'title' }));
    const result = await runCommand(model, ['update-kind', '--type', 'relationship', '--name', 'calls', `--${flag}`, value]);
    expect([result.code, result.stdout]).toEqual([1, '']);
    expect(result.stderr).toContain(`--${flag}:`);
    expect(result.files).toEqual(modelFiles(model));
  });

  it.each([
    [['update-view', '--id', 'board', '--title-text', '{'], '--title-text:'],
    [['update-view', '--id', 'board', '--title-text', '"value"'], '--title-text:'],
    [['update-view', '--id', 'board', '--title-text', '{"md":"a","txt":"b"}'], '--title-text:'],
    [['update-view', '--id', 'board', '--title-text', '{"md":"a","extra":"b"}'], '--title-text:'],
    [['update-view', '--id', 'board', '--title-text', '{"txt":"a\\nb"}'], '--title-text:'],
    [['update-view', '--id', 'board', '--title', 'a', '--title-text', '{"md":"b"}'], '--title:'],
    [['update-view', '--id', 'board', '--title-text', '{"md":"b"}', '--unset-title'], '--title-text:'],
    [['update-view', '--id', 'board', '--description', 'a', '--unset-description'], '--description:'],
    [['update-kind', '--type', 'relationship', '--name', 'calls', '--multiple', 'false', '--unset-multiple'], '--multiple:'],
    [['add-view-rule', '--id', 'board', '--rule', '{"kind":"group","title":{"md":"a"}}'], '--rule.title:'],
    [['add-view-rule', '--id', 'board', '--rule', '{"kind":"style","targets":"app","style":{"sizing":"stretch"}}'], '--rule.style.sizing:'],
    [['add-view-step', '--id', 'flow', '--step', '{"source":"app","target":"db","notes":null}'], '--step.notes:'],
    [['update-relationship', '--source', 'app', '--target', 'db', '--metadata', '{"owner":["ok",false]}'], '--metadata.owner[1]:'],
  ] as const)('rejects %j on the supplied field', async (argv, field) => {
    const result = await runCommand('contract', argv);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(field);
    expect(result.stdout).toBe('');
    expect(result.files).toEqual(modelFiles('contract'));
  });

  it('keeps the last occurrence of the same tagged flag', async () => {
    const result = await changedWrite(['update-view', '--id', 'board', '--title-text', '{"md":"First"}', '--title-text', '{"md":"Second"}'],
      { op: 'updateView', id: 'board', title: { md: 'Second' } }, (m) => m.updateView('board', { title: { md: 'Second' } }));
    expect(result.computed.views.board?.title).toBe('Second');
  });
});

describe('Boolean and text metadata through structured options', SLOW, () => {
  const metadata: MetadataInput = {
    activeFlag: true, inactiveFlag: false, quotedFlag: 'false', snippets: ['ordinary', { md: 'tagged\nitem' }],
  };
  const flags = ['--metadata', JSON.stringify(metadata)];
  const title = { md: 'Tagged deployment' };
  const titleFlags = ['--title-text', JSON.stringify(title)];
  const prod = { id: 'prod' };
  const standby = { id: 'standby' };
  const prodArg = JSON.stringify(prod), standbyArg = JSON.stringify(standby);
  type Outcome = Awaited<ReturnType<typeof changedWrite>>['computed'];
  type Route = [string[], Mutation, (m: LikeC4Mutator) => unknown, (m: LikeC4Mutator) => MetadataMap | undefined,
    (computed: Outcome) => Record<string, string | string[]> | undefined];
  const node = (id: string) => [
    (m: LikeC4Mutator) => m.getDeploymentNode(id)?.metadata, (model: Outcome) => model.deployments.getters[id]?.metadata,
  ] as const;
  const instance = (id: string) => [
    (m: LikeC4Mutator) => m.getDeploymentInstance(id)?.metadata, (model: Outcome) => model.deployments.getters[id]?.metadata,
  ] as const;
  const logical = [
    (m: LikeC4Mutator) => m.getRelationships({ sourceFqn: 'app', targetFqn: 'db' })[0]?.metadata,
    (model: Outcome) => model.relations.find((r) => r.source.model === 'app' && r.target.model === 'db')?.metadata,
  ] as const;
  const app = [
    (m: LikeC4Mutator) => m.getElement('app')?.metadata, (model: Outcome) => model.elements.app?.metadata,
  ] as const;
  const deploymentRelation = (source: string) => [
    (m: LikeC4Mutator) => m.listDeploymentRelationships().find((r) => r.source.id === source)?.metadata,
    (model: Outcome) => model.deployments.relations.find((r) => r.source.deployment === source)?.metadata,
  ] as const;
  const routes: Route[] = [
    [['add-element', '--id', 'created', '--kind', 'service', ...flags], { op: 'addElement', id: 'created', kind: 'service', metadata },
      (m) => m.addElement(null, { name: 'created', kind: 'service', metadata }), (m) => m.getElement('created')?.metadata, (model) => model.elements.created?.metadata],
    [['update-element', '--fqn', 'app', ...flags], { op: 'updateElement', fqn: 'app', metadata }, (m) => m.updateElement('app', { metadata }), ...app],
    [['add-element-extend', '--fqn', 'app', '--file', 'model.c4', ...flags], { op: 'addElementExtend', fqn: 'app', file: 'model.c4', metadata },
      (m) => m.addElementExtend('app', { file: 'model.c4', metadata }), ...app],
    [['add-relationship', '--source', 'db', '--target', 'app', ...flags], { op: 'addRelationship', source: 'db', target: 'app', metadata },
      (m) => m.addRelationship('db', 'app', undefined, { metadata }), (m) => m.getRelationships({ sourceFqn: 'db' })[0]?.metadata,
      (model) => model.relations.find((r) => r.source.model === 'db')?.metadata],
    [['update-relationship', '--source', 'app', '--target', 'db', ...flags], { op: 'updateRelationship', source: 'app', target: 'db', metadata },
      (m) => m.updateRelationship({ source: 'app', target: 'db' }, { metadata }), ...logical],
    [['add-relationship-extend', '--source', 'app', '--target', 'db', '--file', 'model.c4', ...flags],
      { op: 'addRelationshipExtend', source: 'app', target: 'db', file: 'model.c4', metadata },
      (m) => m.addRelationshipExtend({ source: 'app', target: 'db' }, { file: 'model.c4', metadata }), ...logical],
    [['add-deployment-node', '--name', 'newVm', '--kind', 'vm', ...titleFlags, ...flags],
      { op: 'addDeploymentNode', name: 'newVm', kind: 'vm', title, metadata }, (m) => m.addDeploymentNode(null, { name: 'newVm', kind: 'vm', title, metadata }), ...node('newVm')],
    [['update-deployment-node', '--id', 'standby', ...titleFlags, '--style', JSON.stringify(fixedStyle), '--metadata', JSON.stringify({ ...metadata, owner: null })],
      { op: 'updateDeploymentNode', id: 'standby', title, metadata: { ...metadata, owner: null }, style: fixedStyle },
      (m) => m.updateDeploymentNode('standby', { title, metadata: { ...metadata, owner: null }, style: fixedStyle }), ...node('standby')],
    [['add-deployment-extend', '--node', 'prod', '--file', 'model.c4', ...flags], { op: 'addDeploymentExtend', node: 'prod', file: 'model.c4', metadata },
      (m) => m.addDeploymentExtend('prod', { file: 'model.c4', metadata }), ...node('prod')],
    [['add-deployment-instance', '--node', 'prod.worker', '--element', 'db', '--name', 'copy', ...titleFlags, ...flags],
      { op: 'addDeploymentInstance', node: 'prod.worker', element: 'db', name: 'copy', title, metadata },
      (m) => m.addDeploymentInstance('prod.worker', { element: 'db', name: 'copy', title, metadata }), ...instance('prod.worker.copy')],
    [['update-deployment-instance', '--id', 'prod.worker.unit', ...titleFlags, ...flags],
      { op: 'updateDeploymentInstance', id: 'prod.worker.unit', title, metadata },
      (m) => m.updateDeploymentInstance('prod.worker.unit', { title, metadata }), ...instance('prod.worker.unit')],
    [['add-deployment-relationship', '--source', standbyArg, '--target', prodArg, ...titleFlags, ...flags],
      { op: 'addDeploymentRelationship', source: standby, target: prod, title, metadata },
      (m) => m.addDeploymentRelationship(standby, prod, { title, metadata }), ...deploymentRelation('standby')],
    [['update-deployment-relationship', '--source', prodArg, '--target', standbyArg, ...titleFlags, ...flags],
      { op: 'updateDeploymentRelationship', source: prod, target: standby, title, metadata },
      (m) => m.updateDeploymentRelationship({ source: prod, target: standby }, { title, metadata }), ...deploymentRelation('prod')],
  ];
  it.each(routes.map(([args, ...rest]) => [args[0], args, ...rest] as const))('%s preserves scalar types and text-array forms',
    async (_, args, mutation, call, read, getComputed) => {
      const result = await changedWrite(args, mutation, call);
      expect(result.source).toMatch(/activeFlag true\s+inactiveFlag false\s+quotedFlag 'false'/);
      expect(result.source).toMatch(/snippets \[\s*'ordinary',\s*(?:'''|""")[\s\S]*tagged/);
      const library = LikeC4Mutator.fromFiles(result.files);
      expect(read(library)).toEqual({ activeFlag: true, inactiveFlag: false, quotedFlag: 'false', snippets: ['ordinary', 'tagged\nitem'] });
      expect(getComputed(result.computed)).toEqual({ activeFlag: 'true', inactiveFlag: 'false', quotedFlag: 'false', snippets: ['ordinary', 'tagged\nitem'] });
      if ('title' in mutation && mutation.title) {
        const type = mutation.op === 'addDeploymentRelationship' || mutation.op === 'updateDeploymentRelationship'
          ? 'RelationStringProperty' : 'ElementStringProperty';
        expectMarkdown(result.ast, type, 'title', 'Tagged deployment');
      }
      if (mutation.op === 'updateDeploymentNode') {
        expect(result.source).not.toContain("owner 'old owner'");
        expect(result.computed.deployments.getters.standby?.title).toBe('Tagged deployment');
        expect(result.computed.deployments.elements.standby?.style?.sizing).toBe('fixed');
      }
    });
});

describe('lc4m-15.32.1 row 22: add-view-rule / replace-view-rule with rules of other kinds write the literal text', SLOW, () => {
  it.each([
    [
      'a style rule',
      ['add-view-rule', '--id', 'landing', '--rule', '{"kind":"style","targets":"portal.web","style":{"color":"red"},"notation":"Web"}'],
      "      navigateTo checkout\n    }\n",
      "      navigateTo checkout\n    }\n    style portal.web {\n      color red\n      notation 'Web'\n    }\n",
    ],
    [
      'a nested group',
      [
        'replace-view-rule',
        '--id',
        'platform',
        '--address',
        '{"index":1,"text":"exclude jobs"}',
        '--rule',
        '{"kind":"group","title":"Jobs","rules":[{"kind":"group","rules":[{"kind":"include","expression":"jobs"}]}]}',
      ],
      '    exclude jobs\n',
      "    group 'Jobs' {\n      group {\n        include jobs\n      }\n    }\n",
    ],
    [
      'a group without rules',
      ['add-view-rule', '--id', 'landing', '--rule', '{"kind":"group","title":"G"}'],
      "      navigateTo checkout\n    }\n",
      "      navigateTo checkout\n    }\n    group 'G' {\n    }\n",
    ],
  ])('%s', async (_, args, from, to) => {
    const command = await runCommand('flows', args);
    expect(command.stderr).toBe('');
    expect(command.code).toBe(0);
    // `platform.c4` is written with CRLF line endings, which the write keeps.
    const crlf = (text: string): string => text.replace(/\n/g, '\r\n');
    const before = modelFiles('flows')['platform.c4']!;
    expect(before.split(crlf(from))).toHaveLength(2);
    expect(command.files['platform.c4']).toBe(before.replace(crlf(from), crlf(to)));
    await expectValidLikeC4(command.files);
  });
});

describe('lc4m-15.32.1 row 31: update-view --order / --unset-order', SLOW, () => {
  it.each([
    ['--order 3', ['--order', '3'], '    order 3\n'],
    ['--unset-order', ['--unset-order'], ''],
  ])('%s writes the literal text', async (_, flags, line) => {
    const command = await runCommand('rules', ['update-view', '--id', 'v', ...flags]);
    expect(command.stderr).toBe('');
    expect(command.code).toBe(0);
    expect(command.files['model.c4']).toBe(modelFiles('rules')['model.c4']!.replace('    order 1\n', line));
  });

  it.each(
    [['--order', 'abc'], ['--order', '3', '--unset-order']].flatMap((flags) =>
      [false, true].map((json) => [`${flags.join(' ')}${json ? ' --json' : ''}`, json ? [...flags, '--json'] : flags] as const),
    ),
  )('rejects %s naming the flag, nothing written', async (_, flags) => {
    const command = await runCommand('rules', ['update-view', '--id', 'v', ...flags]);
    expect(command.code).toBe(1);
    expect(command.stdout).toBe('');
    expect(command.stderr.startsWith('Error: --order: ')).toBe(true);
    expect(command.files).toEqual(modelFiles('rules'));
  });
});

describe('lc4m-15.32.1 row 34: update-view --folder and add-view --folder', SLOW, () => {
  const BEFORE = MODELS.folders['model.c4'];
  const MOVED = '  view moved {\n    include app\n  }\n';

  it.each([
    ['update-view --folder Team', ['update-view', '--id', 'moved', '--folder', 'Team'], { op: 'updateView', id: 'moved', folder: 'Team' },
      BEFORE.replace(MOVED, '').replace("views 'Team' {\n}\n", `views 'Team' {\n${MOVED}}\n`)],
    ['update-view --unset-folder', ['update-view', '--id', 'moved', '--unset-folder'], { op: 'updateView', id: 'moved', folder: null },
      BEFORE.replace(MOVED, '').replace('    include *\n  }\n}\n', `    include *\n  }\n${MOVED}}\n`)],
    ['add-view --folder New', ['add-view', '--id', 'fresh', '--type', 'element', '--folder', 'New'], { op: 'addView', id: 'fresh', type: 'element', folder: 'New' },
      `${BEFORE}\nviews 'New' {\n  view fresh {\n    include *\n    autoLayout TopBottom\n  }\n}\n`],
    ['add-view --folder Team', ['add-view', '--id', 'fresh', '--type', 'element', '--folder', 'Team'], { op: 'addView', id: 'fresh', type: 'element', folder: 'Team' },
      BEFORE.replace("views 'Team' {\n}\n", "views 'Team' {\n  view fresh {\n    include *\n    autoLayout TopBottom\n  }\n}\n")],
  ] as const)('%s equals apply and writes the literal text', async (_, args, mutation, text) => {
    const { command } = await expectSameAsApply('folders', args, mutation);
    expect(command.files['model.c4']).toBe(text);
  });

  it.each([
    ['update-view', ['update-view', '--id', 'moved', '--folder', 'A\nB'], { op: 'updateView', id: 'moved', folder: 'A\nB' }],
    ['add-view', ['add-view', '--id', 'fresh', '--type', 'element', '--folder', 'A\nB'], { op: 'addView', id: 'fresh', type: 'element', folder: 'A\nB' }],
  ] as const)('%s rejects a folder with a line break as apply does, naming the flag', async (_, args, mutation) => {
    const { apply } = await expectSameAsApply('folders', args, mutation, { field: 'folder', flag: 'folder' });
    expect(apply.code).toBe(1);
  });
});

describe('lc4m-15.32.1 row 40: update-global-rule — a kind change, an expression change, a rejected replacement', SLOW, () => {
  const BEFORE = MODELS.groups['model.c4'];
  const args = (index: number, rule: string): string[] => ['update-global-rule', '--type', 'predicateGroup', '--name', 'pg', '--address', `{"index":${index}}`, '--rule', rule];

  it.each([
    ['a kind change', 1, '{"kind":"exclude","expression":"app.db"}', { kind: 'exclude', expression: 'app.db' }, '    include app.api\n    exclude app.db\n'],
    ['an expression change', 0, '{"kind":"include","expression":"app"}', { kind: 'include', expression: 'app' }, '    include app\n    include app.db\n'],
  ] as const)('%s equals apply and writes the literal text', async (_, index, json, rule, lines) => {
    const { command } = await expectSameAsApply('groups', args(index, json), { op: 'updateGlobalRule', type: 'predicateGroup', name: 'pg', address: { index }, rule });
    expect(command.files['model.c4']).toBe(BEFORE.replace('    include app.api\n    include app.db\n', lines));
  });

  it('a rejected replacement equals apply, naming the flag, nothing written', async () => {
    const { apply } = await expectSameAsApply(
      'groups',
      args(0, '{"kind":"include","expression":"nope"}'),
      { op: 'updateGlobalRule', type: 'predicateGroup', name: 'pg', address: { index: 0 }, rule: { kind: 'include', expression: 'nope' } },
      { field: 'rule.expression', flag: 'rule.expression' },
    );
    expect(apply.code).toBe(1);
  });

  it('a style patch of a style group rule equals apply and writes the literal text', async () => {
    const { command } = await expectSameAsApply(
      'groups',
      ['update-global-rule', '--type', 'styleGroup', '--name', 'sg', '--address', '{"index":0}', '--rule', '{"kind":"style","style":{"color":"amber"}}'],
      { op: 'updateGlobalRule', type: 'styleGroup', name: 'sg', address: { index: 0 }, rule: { kind: 'style', style: { color: 'amber' } } },
    );
    expect(command.files['model.c4']).toBe(
      BEFORE.replace('  styleGroup sg {\n    style app {\n      color red\n    }\n', '  styleGroup sg {\n    style app {\n      color amber\n    }\n'),
    );
  });
});

describe('lc4m-15.32.1 row 27: move-view-rule writes the literal text', SLOW, () => {
  it('moves the global predicate before the style rule', async () => {
    const command = await runCommand('rules', ['move-view-rule', '--id', 'v', '--from', '{"index":3,"text":"global predicate pg"}', '--to', '[1]']);
    expect(command.stderr).toBe('');
    expect(command.code).toBe(0);
    const before = modelFiles('rules')['model.c4']!;
    expect(command.files['model.c4']).toBe(
      before.replace('    global predicate pg\n', '').replace('    include *, cloud.*\n', '    include *, cloud.*\n    global predicate pg\n'),
    );
  });
});

describe('lc4m-15.32.1 row 25: update-view-rule writes the literal text', SLOW, () => {
  it.each([
    [
      'a merge patch',
      '{"kind":"style","style":{"color":"amber","shape":"cylinder"}}',
      "      color red\n      notation 'API'\n    }\n",
      "      color amber\n      notation 'API'\n      shape cylinder\n    }\n",
    ],
    ['a null removal', '{"kind":"style","notation":null}', "      color red\n      notation 'API'\n    }\n", '      color red\n    }\n'],
  ])('%s', async (_, patch, from, to) => {
    const command = await runCommand('rules', ['update-view-rule', '--id', 'v', '--address', '{"index":1}', '--patch', patch]);
    expect(command.stderr).toBe('');
    expect(command.code).toBe(0);
    const before = modelFiles('rules')['model.c4']!;
    expect(before.split(from)).toHaveLength(2);
    expect(command.files['model.c4']).toBe(before.replace(from, to));
  });

  it('a rank value removal', async () => {
    const command = await runCommand('rules', ['update-view-rule', '--id', 'v', '--address', '{"index":2}', '--patch', '{"kind":"rank","value":null}']);
    expect(command.stderr).toBe('');
    expect(command.code).toBe(0);
    const before = modelFiles('rules')['model.c4']!;
    expect(before.split('    rank same {')).toHaveLength(2);
    expect(command.files['model.c4']).toBe(before.replace('    rank same {', '    rank {'));
  });

  it('a multiple merge, and its removal by null', async () => {
    const dir = workspace('rules');
    const before = modelFiles('rules')['model.c4']!;
    const set = await run(['update-view-rule', '--dir', dir, '--id', 'v', '--address', '{"index":1}', '--patch', '{"kind":"style","style":{"multiple":true}}']);
    expect([set.stderr, set.code]).toEqual(['', 0]);
    expect(readTree(dir)['model.c4']).toBe(before.replace("      notation 'API'\n    }\n", "      notation 'API'\n      multiple true\n    }\n"));
    const unset = await run(['update-view-rule', '--dir', dir, '--id', 'v', '--address', '{"index":1}', '--patch', '{"kind":"style","style":{"multiple":null}}']);
    expect([unset.stderr, unset.code]).toEqual(['', 0]);
    expect(readTree(dir)['model.c4']).toBe(before);
  });

  it('an includeAncestors value replaced', async () => {
    const command = await runCommand('styles', [
      'update-view-rule',
      '--id',
      'euDeploy',
      '--address',
      '{"index":5,"text":"includeAncestors true"}',
      '--patch',
      '{"kind":"includeAncestors","value":false}',
    ]);
    expect(command.stderr).toBe('');
    expect(command.code).toBe(0);
    const before = modelFiles('styles')['platform.c4']!;
    expect(before.split('    includeAncestors true\n')).toHaveLength(2);
    expect(command.files['platform.c4']).toBe(before.replace('    includeAncestors true\n', '    includeAncestors false\n'));
  });
});

describe('apply validates the whole file before applying any mutation', SLOW, () => {
  const BLOCK = { file: 'model.c4', index: 0 };
  // Each second mutation is invalid in form; the first is valid in form and the library would reject it on mutations[0].id.
  it.each([
    [{ op: 'updateViewRule', id: 'v', address: { index: 2 }, patch: { kind: 'rank', value: 'bogus' } }, 'patch.value'],
    [{ op: 'updateViewRule', id: 'v', address: { index: 0 }, patch: { kind: 'includeAncestors', value: 'yes' } }, 'patch.value'],
    [{ op: 'updateViewRule', id: 'v', address: { index: 3 }, patch: { kind: 'globalPredicate' } }, 'patch.name'],
    [{ op: 'updateViewRule', id: 'v', address: { index: 3 }, patch: { kind: 'globalStyle' } }, 'patch.name'],
    [{ op: 'removeViewRule', id: 'v', address: { index: -1 } }, 'address.index'],
    [{ op: 'removeViewRule', id: 'v', address: { path: [-1] } }, 'address.path[0]'],
    [{ op: 'removeViewRule', id: 'v', address: { index: 0, text: 1 } }, 'address.text'],
    [{ op: 'removeViewsBlockStyle', block: BLOCK, address: { index: '0' } }, 'address.index'],
    [{ op: 'updateView', id: 'v', order: 'x' }, 'order'],
    [{ op: 'updateView', id: 'v', routing: 'bogus' }, 'routing'],
    [{ op: 'updateView', id: 'v', variant: 'bogus' }, 'variant'],
    [{ op: 'replaceViewRule', id: 'v', rule: { kind: 'include', expression: 'cloud' } }, 'address'],
    [{ op: 'moveViewRule', id: 'v', to: [0] }, 'from'],
    [{ op: 'moveViewRule', id: 'v', from: { index: 0 } }, 'to'],
    [{ op: 'updateViewsBlockStyle', block: BLOCK, address: { index: 0 } }, 'patch'],
    [{ op: 'updateViewsBlockStyle', block: BLOCK, patch: { kind: 'style', notation: 'x' } }, 'address'],
    [{ op: 'removeViewsBlockStyle', block: BLOCK }, 'address'],
    [{ op: 'addGlobalRule', type: 'bogus', name: 'pg', rule: { kind: 'include', expression: 'app' } }, 'type'],
    [{ op: 'updateGlobalRule', type: 'bogus', name: 'pg', address: { index: 0 }, rule: { kind: 'include', expression: 'app' } }, 'type'],
    [{ op: 'updateGlobalRule', type: 'predicateGroup', name: 'pg', rule: { kind: 'include', expression: 'app' } }, 'address'],
    [{ op: 'removeGlobal', type: 'bogus', name: 'pg' }, 'type'],
    [{ op: 'removeGlobal', type: 'style', name: 'hot', cascade: 'yes' }, 'cascade'],
    [{ op: 'renameGlobal', type: 'bogus', name: 'pg', newName: 'pg2' }, 'type'],
    [{ op: 'removeGlobalRule', type: 'bogus', name: 'pg', address: { index: 0 } }, 'type'],
    [{ op: 'removeGlobalRule', type: 'predicateGroup', name: 'pg' }, 'address'],
    [{ op: 'addGlobalStyle', name: 'cold', targets: 'app', notation: 1 }, 'notation'],
    [{ op: 'addGlobalStyle', name: 'cold', targets: 'app', file: 1 }, 'file'],
    [{ op: 'addGlobalPredicateGroup', name: 'np', predicates: [{ kind: 'include', expression: 'app' }], file: 1 }, 'file'],
  ] as const)('%j is rejected at its path before the first mutation is applied', async (bad, path) => {
    const apply = await runApply('rules', [{ op: 'updateView', id: 'nope', title: 'x' }, bad]);
    expect(apply.code).toBe(1);
    expect(apply.stdout).toBe('');
    expect(apply.stderr.startsWith(`Error: mutations[1].${path}: `), apply.stderr).toBe(true);
    expect(apply.files).toEqual(modelFiles('rules'));
  });

  it.each([
    ['blocks', { op: 'removeViewsBlockStyle', block: BLOCK, address: { index: 0, at: 1 } }, 'address.at'],
    ['blocks', { op: 'updateViewsBlock', block: { ...BLOCK, at: 1 }, folder: 'X' }, 'block.at'],
    ['rules', { op: 'addViewRule', id: 'v', rule: { kind: 'include', expression: 'cloud' }, into: { path: [0], at: 1 } }, 'into.at'],
    ['blocks', { op: 'addViewsBlockStyle', block: BLOCK, rule: { kind: 'style', targets: 'app', style: { color: 'red' } }, before: { index: 0, at: 1 } }, 'before.at'],
    ['groups', { op: 'addGlobalRule', type: 'predicateGroup', name: 'pg', rule: { kind: 'include', expression: 'app' }, before: { index: 0, at: 1 } }, 'before.at'],
    ['groups', { op: 'updateGlobalRule', type: 'predicateGroup', name: 'pg', address: { index: 0, at: 1 }, rule: { kind: 'include', expression: 'app' } }, 'address.at'],
    ['blocks', { op: 'addGlobalPredicateGroup', name: 'np', predicates: [{ kind: 'include', expression: 'app', where: 'x' }] }, 'predicates[0].where'],
    ['groups', { op: 'updateGlobalStyle', name: 'hot', patch: { bogus: 1 } }, 'patch.bogus'],
    ['blocks', { op: 'updateViewsBlock', folder: 'X' }, 'block'],
    ['groups', { op: 'updateGlobalStyle', name: 'hot' }, 'patch'],
  ] as const)('%s: %j, an unknown field or a missing object, is rejected at its path, nothing written', async (model, mutation, path) => {
    const apply = await runApply(model, mutation);
    expect(apply.code).toBe(1);
    expect(apply.stdout).toBe('');
    expect(apply.stderr.startsWith(`Error: mutations[0].${path}: `), apply.stderr).toBe(true);
    expect(apply.files).toEqual(modelFiles(model));
  });

  it.each([
    ['routing', 'rules', 'v', { routing: 'ortho' }, { routing: null }, (v: { routing?: string }) => v.routing],
    ['variant', 'flows', 'delivery', { variant: 'sequence' }, { variant: null }, (v: { variant?: string }) => v.variant],
  ] as const)('apply sets the %s and removes it with null', async (_, model, id, set, unset, read) => {
    const apply = await runApply(model, [
      { op: 'updateView', id, ...set },
      { op: 'updateView', id, ...unset },
    ]);
    expect([apply.stderr, apply.code]).toEqual(['', 0]);
    expect(read(LikeC4Mutator.fromFiles(apply.files).getView(id)! as never)).toBeUndefined();
    const once = await runApply(model, { op: 'updateView', id, ...set });
    expect([once.stderr, once.code]).toEqual(['', 0]);
    expect(read(LikeC4Mutator.fromFiles(once.files).getView(id)! as never)).toBe(Object.values(set)[0]);
  });
});

// ---------------------------------------------------------------------------
// Row 9: text output
// ---------------------------------------------------------------------------

describe("row 9: a generated command prints apply's lines without the summary, or '<operation>: done'", SLOW, () => {
  it.each(CASES.map((c) => [label(c), c] as const))('%s', async (_, c) => {
    expect(applyLines((await applyOf(c)).stdout)).toEqual(c.output ?? []);
    const command = await commandOf(c);
    expect(command.code).toBe(0);
    expect(command.stderr).toBe('');
    expect(command.stdout.split('\n')).toEqual([...(c.output ?? [`${c.mutation.op}: done`]), '']);
  });

  it.each([
    {
      name: "remove-view on the row-1 model prints apply's cascade / emptied-par lines",
      model: 'modelA' as const,
      args: ['remove-view', '--id', 'base', '--cascade'],
      mutation: { op: 'removeView', id: 'base', cascade: true },
    },
    {
      name: "remove-view-step on the row-1 model prints apply's cascade / emptied-par lines",
      model: 'modelB' as const,
      args: ['remove-view-step', '--id', 'flow', '--address', '{"path":[0,0]}'],
      mutation: { op: 'removeViewStep', id: 'flow', address: { path: [0, 0] } },
    },
    {
      name: 'reports mixed step cleanup once in legacy order for apply and standalone',
      model: 'mixedFlowLedger' as const,
      args: flowArgs('remove-view-step', ['--address', { path: [0, 0, 0, 0] }]),
      mutation: { op: 'removeViewStep', id: 'flow', address: { path: [0, 0, 0, 0] } },
      expected: {
        files: { 'model.c4': MIXED_FLOW_MODEL.replace(MIXED_FLOW, '') },
        lines: [
          '  removeViewStep: removed the emptied par block(s) [0,0,0], [0]',
          "  removeViewStep: removed the emptied opt at [0,0] in view 'flow'",
        ],
      },
    },
  ].map((entry) => [entry.name, entry] as const))('%s', async (_, { model, args, mutation, expected }) => {
    const apply = await runApply(model, mutation);
    expect(apply.stderr).toBe('');
    expect(apply.code).toBe(0);
    const lines = applyLines(apply.stdout);
    expect(lines.length).toBeGreaterThan(0);
    if (expected) {
      expect(lines).toEqual(expected.lines);
      expect(apply.files).toEqual(expected.files);
    }
    const command = await runCommand(model, args);
    expect(command.stderr).toBe('');
    expect(command.code).toBe(0);
    expect(command.stdout.split('\n')).toEqual([...lines, '']);
    expect(command.files).toEqual(apply.files);
  });
});

describe('remove-element results and apply cascade output', SLOW, () => {
  it.each([
    {
      name: 'reports the implicitly removed catch in JSON and both text routes',
      model: 'handlerCascade' as const,
      fqn: 'removed',
      after: { 'model.c4': HANDLER_PREFIX + HANDLER_PRIMARY + HANDLER_SUFFIX },
      ledger: [{ kind: 'catch', view: 'flow', path: [0, 1] }],
      lines: [
        '  removeElement: cascade removed model.c4:14:7 (step-endpoint)',
        "  removeElement: removed the emptied catch at [0,1] in view 'flow'",
      ],
    },
    {
      name: 'reports every mixed cascade cleanup inside out for apply and standalone',
      model: 'mixedFlowLedger' as const,
      fqn: 'db',
      after: { 'model.c4': MIXED_FLOW_MODEL.replace('  db = system\n', '').replace(MIXED_FLOW, '') },
      ledger: [
        { kind: 'parallel', view: 'flow', path: [0, 0, 0] },
        { kind: 'opt', view: 'flow', path: [0, 0] },
        { kind: 'par', view: 'flow', path: [0] },
      ],
      lines: [
        '  removeElement: cascade removed model.c4:9:35 (step-endpoint)',
        "  removeElement: removed the emptied parallel at [0,0,0] in view 'flow'",
        "  removeElement: removed the emptied opt at [0,0] in view 'flow'",
        "  removeElement: removed the emptied par at [0] in view 'flow'",
      ],
    },
  ].map((entry) => [entry.name, entry] as const))('%s', async (_, { model, fqn, after, ledger, lines }) => {
    const args = ['remove-element', '--fqn', fqn, '--cascade'];
    await expectValidLikeC4(modelFiles(model));
    const json = await runCommand(model, [...args, '--json']);
    expect(json.code).toBe(0);
    expect(json.stderr).toBe('');
    expect(json.files).toEqual(after);
    expect(JSON.parse(json.stdout)).toMatchObject({
      operation: 'removeElement',
      result: {
        removedRelationships: [],
        implicitFlowRemovals: ledger,
      },
    });

    const command = await runCommand(model, args);
    const apply = await runApply(model, { op: 'removeElement', fqn, cascade: true });
    expect(apply).toEqual({ code: 0, stderr: '', files: after, stdout: [`  removeElement: removed '${fqn}'`, ...lines, SUMMARY, ''].join('\n') });
    expect(command).toEqual({ code: 0, stderr: '', files: after, stdout: [`Removed element '${fqn}'`, ...lines, ''].join('\n') });
  });
});

// ---------------------------------------------------------------------------
// Row 10: the --json envelope
// ---------------------------------------------------------------------------

describe('row 10: with --json a generated command prints only {"operation", "result"}', SLOW, () => {
  it.each(CASES.map((c) => [label(c), c] as const))('%s', async (_, c) => {
    const command = await runCommand(c.model, [...c.args, '--json']);
    expect(command.stderr).toBe('');
    expect(command.code).toBe(0);
    const before = modelFiles(c.model);
    const configured = transportModels.includes(c.model);
    const library = configured
      ? (await LikeC4Workspace.fromFiles({ rootName: 'fixture', files: dslSources(before), configs: transportConfigs })).bind('consumer')
      : LikeC4Mutator.fromFiles(before);
    const value = c.call(library);
    const result = value === undefined ? null : (JSON.parse(JSON.stringify(value)) as unknown);
    expect(JSON.parse(command.stdout)).toStrictEqual({ operation: c.mutation.op, result });
    if (c.expected) expect(result).toEqual(c.expected.result === undefined ? { changedFiles: [c.expected.file] } : c.expected.result);
    // The library call with the same arguments writes the same files.
    expect(command.files).toEqual({ ...before, ...library.serialize() });
    const apply = await applyOf(c);
    expect(command.files).toEqual(apply.files);
    if (c.expected?.view && c.expected.steps) {
      const { file, edit, view, steps } = c.expected;
      expect(command.files).toEqual({ ...before, [file]: edit(before[file]!) });
      for (const actual of [LikeC4Mutator.fromFiles(command.files), LikeC4Mutator.fromFiles(apply.files), library]) {
        expect(actual.getView(view)).toMatchObject({ type: 'dynamic', steps });
      }
    }
    if (configured) await expectValidLikeC4(dslSources(command.files), { configuredProjects: transportProjects });
  });
});

// ---------------------------------------------------------------------------
// Row 11: rejections
// ---------------------------------------------------------------------------

interface Rejection {
  model: Model;
  args: string[];
  mutation: Record<string, unknown>;
  /** The rejected field of `apply`'s path (null: the whole operation) and its flag */
  field: string | null;
  flag: string | null;
  /** A direct API control for a new nested flow contract. */
  direct?: { field: string; call: (m: LikeC4Mutator) => unknown };
  /** A post-load refusal whose detail is the same in all transports. */
  sameDetail?: true;
}

const ZONE_TAGS = (op: string, extra: Record<string, unknown>, args: string[]): Rejection => ({
  model: 'zones', args, mutation: { op, ...extra }, field: 'tags', flag: 'tags',
});

const exactFailure = (
  op: Mutation['op'], model: Model, options: Record<string, unknown>,
  args: string[], field: string, call: (m: LikeC4Mutator) => unknown, libraryField = field,
): Rejection => ({ model, args, mutation: { op, id: 'flow', ...options }, field, flag: field, direct: { field: libraryField, call } });

const staleOpt: ViewFlowAddress = { ...optAddress, text: optAddress.text + ' ' };
const staleBranch = { ...branchAddress, text: branchAddress.text + ' ' };
const staleCatch = { ...catchAddress, text: catchAddress.text + ' ' };
const strayTitle = '\uD800';
const titlePatch: ViewFlowTitlePatch = { title: strayTitle };
const malformedFlowField = { keyword: 'alt', parts: [{ keyword: 'when', statements: [{ ...peer, unexpected: true }] }] };
const malformedParts = { keyword: 'alt', parts: { keyword: 'when', statements: [peer] } };
const malformedPart = { keyword: 'catch', statements: [[peer]] };
const malformedPartPath = { path: [2, 0.5] };
const staleMove = { path: [0], text: 'app -> db' };
const recover = { path: [0] };
const extract = { path: [0, 0, 0, 0] };
const suppressedDestination = [1, 1, 1];
const malformedStepAddress = { path: [1, 0.5] };
const malformedDestination = [1, -1];
const absentFlowPath = [8];
const absentFlowAddress = { path: absentFlowPath };
const rejectedChainFlow: ViewAuthoredFlowSpec = { keyword: 'alt', parts: [{ keyword: 'when', statements: [MISSING_CHAIN] }] };
const rejectedChainPart: ViewAuthoredFlowPartSpec = { keyword: 'when', statements: [MISSING_CHAIN] };
const unsupportedHop: ViewChainSpec = { segments: [CHAIN.segments[0], { target: 'ext', kind: 'unknown' }] };
const lateInitialSteps = [peer, authoredFlow, unsupportedHop];
const emptyChain = { segments: [] };

describe('decoding chain mutations before workspace writes', () => {
  const insertion = { op: 'addViewChainSegment', id: 'flow', address: { path: [0] }, at: 1, segment: { target: 'ext' } };

  it.each([
    [{ ...insertion, address: undefined }, 'address', 'required a chain address { path, text? } is missing'],
    [{ ...insertion, address: { path: [0], extra: true } }, 'address.extra', "unknown field 'extra' for a chain address; expected one of path, text"],
    [{ ...insertion, address: {} }, 'address.path', 'required path is missing'],
    [{ ...insertion, address: { path: [0], text: 7 } }, 'address.text', 'expected a string, got a number'],
    [{ ...insertion, at: -1 }, 'at', 'expected a non-negative integer'],
    [{ ...insertion, at: 0 }, 'segment.source', 'expected a string'],
    [{ ...insertion, segment: { source: 'db', target: 'ext' } }, 'segment.source', 'unsupported field'],
    [{ op: 'addViewChain', id: 'flow', chain: CHAIN, path: [] }, 'path', 'expected a path'],
  ])('decodes %j and reports the exact field %s', (mutation, field, detail) => {
    expect(() => parseMutationsFile({ mutations: [mutation] })).toThrow(expect.objectContaining({
      name: MutationsFileError.name, path: `mutations[0].${field}`, detail: expect.stringContaining(detail),
    }));
  });

  it('accepts a text guard and a source at the first hop boundary', () => {
    const mutation = { ...insertion, address: { path: [0], text: CHAIN_LINE.trim() }, at: 0, segment: { source: 'db', target: 'ext' } };
    expect(parseMutationsFile({ mutations: [mutation] }).mutations).toEqual([mutation]);
  });
});

it('requires a move destination when decoding a part move', () => {
  expect(() => parseMutationsFile({ mutations: [{ op: 'moveViewFlowPart', id: 'flow', from: { path: [0, 0] } }] }))
    .toThrow(expect.objectContaining({ name: MutationsFileError.name, path: 'mutations[0].to', detail: 'required path is missing' }));
});

it('checks a supplied segment even for whole-step removal', () => {
  expect(() => parseMutationsFile({ mutations: [{ op: 'removeViewStep', id: 'flow', address: { path: [0], segment: -1 } }] }))
    .toThrow(expect.objectContaining({ name: MutationsFileError.name, path: 'mutations[0].address.segment',
      detail: 'expected a non-negative integer, got -1' }));
});

const FLOW_REJECTIONS: Rejection[] = [
  exactFailure('moveViewFlowPart', 'structuredFlow', { from: { path: [2, 8] }, to: [2, 0] },
    flowArgs('move-view-flow-part', ['--from', { path: [2, 8] }], ['--to', [2, 0]]), 'from',
    (m) => m.moveViewFlowPart('flow', { path: [2, 8] }, [2, 0])),
  exactFailure('moveViewFlowPart', 'structuredFlow', { from: branchAddress, to: [2, 9] },
    flowArgs('move-view-flow-part', ['--from', branchAddress], ['--to', [2, 9]]), 'to',
    (m) => m.moveViewFlowPart('flow', branchAddress, [2, 9])),
  exactFailure('moveViewFlowPart', 'structuredFlow', { from: staleBranch, to: [2, 2] },
    flowArgs('move-view-flow-part', ['--from', staleBranch], ['--to', [2, 2]]), 'from.text',
    (m) => m.moveViewFlowPart('flow', staleBranch, [2, 2]), 'text'),
  exactFailure('addViewChain', 'structuredFlow', { chain: MISSING_CHAIN },
    flowArgs('add-view-chain', ['--chain', MISSING_CHAIN]), 'chain.segments[1].target',
    (m) => m.addViewChain('flow', MISSING_CHAIN)),
  exactFailure('addViewChain', 'structuredFlow', { id: 'unknown', chain: emptyChain },
    ['add-view-chain', '--id', 'unknown', ...select('--chain', emptyChain)], 'chain.segments',
    (m) => m.addViewChain('unknown', emptyChain as unknown as ViewChainSpec), 'id'),
  {
    ...exactFailure('addViewFlow', 'structuredFlow', { path: [4], flow: rejectedChainFlow },
      flowArgs('add-view-flow', ['--path', [4]], ['--flow', rejectedChainFlow]), 'flow.parts[0].statements[0].segments[1].target',
      (m) => m.addViewFlow('flow', [4], rejectedChainFlow)),
    sameDetail: true,
  },
  {
    ...exactFailure('addViewFlowPart', 'structuredFlow', { path: [2, 0], part: rejectedChainPart },
      flowArgs('add-view-flow-part', ['--path', [2, 0]], ['--part', rejectedChainPart]), 'part.statements[0].segments[1].target',
      (m) => m.addViewFlowPart('flow', [2, 0], rejectedChainPart)),
    sameDetail: true,
  },
  exactFailure('addViewChainSegment', 'chainWrite', { address: absentFlowAddress, at: 1, segment: hopInput },
    flowArgs('add-view-chain-segment', ['--address', absentFlowAddress], ['--at', 1], ['--segment', hopInput]), 'address.path',
    (m) => m.addViewChainSegment('flow', absentFlowAddress, 1, hopInput), 'path'),
  exactFailure('addViewChainSegment', 'chainWrite', { address: { path: [0], text: 'old chain' }, at: 1, segment: hopInput },
    flowArgs('add-view-chain-segment', ['--address', { path: [0], text: 'old chain' }], ['--at', 1], ['--segment', hopInput]), 'address.text',
    (m) => m.addViewChainSegment('flow', { path: [0], text: 'old chain' }, 1, hopInput), 'text'),
  exactFailure('addViewChainSegment', 'chainCycle', { address: { path: [0] }, at: 1, segment: { target: 'x' } },
    flowArgs('add-view-chain-segment', ['--address', { path: [0] }], ['--at', 1], ['--segment', { target: 'x' }]), 'at',
    (m) => m.addViewChainSegment('flow', { path: [0] }, 1, { target: 'x' })),
  exactFailure('addViewChainSegment', 'chainWrite', { address: { path: [0] }, at: 1, segment: { target: 'missing' } },
    flowArgs('add-view-chain-segment', ['--address', { path: [0] }], ['--at', 1], ['--segment', { target: 'missing' }]), 'segment.target',
    (m) => m.addViewChainSegment('flow', { path: [0] }, 1, { target: 'missing' })),
  exactFailure('removeViewChainSegment', 'chainReturn', { address: hopAddress },
    flowArgs('remove-view-chain-segment', ['--address', hopAddress]), 'address.segment',
    (m) => m.removeViewChainSegment('flow', hopAddress), 'segment'),
  exactFailure('removeViewChainSegment', 'structuredFlow', { address: hopAddress },
    flowArgs('remove-view-chain-segment', ['--address', hopAddress]), 'address.path',
    (m) => m.removeViewChainSegment('flow', hopAddress), 'path'),
  exactFailure('addView', 'structuredFlow', { id: 'initialized', type: 'dynamic', steps: lateInitialSteps },
    ['add-view', '--id', 'initialized', '--type', 'dynamic', ...select('--steps', lateInitialSteps)], 'steps[2].segments[1].kind',
    (m) => m.addView({ id: 'initialized', type: 'dynamic', steps: lateInitialSteps })),
  exactFailure('updateViewFlow', 'structuredFlow', { address: absentFlowAddress, patch: { title: 'New' } },
    flowArgs('update-view-flow', ['--address', absentFlowAddress], ['--patch', { title: 'New' }]), 'address.path',
    (m) => m.updateViewFlow('flow', absentFlowAddress, { title: 'New' }), 'path'),
  exactFailure('addViewFlow', 'structuredFlow', { path: absentFlowPath, flow: authoredFlow },
    flowArgs('add-view-flow', ['--path', absentFlowPath], ['--flow', authoredFlow]), 'path',
    (m) => m.addViewFlow('flow', absentFlowPath, authoredFlow)),
  exactFailure('updateViewFlow', 'structuredFlow', { address: staleOpt, patch: { title: '' } },
    flowArgs('update-view-flow', ['--address', staleOpt], ['--patch', { title: '' }]), 'address.text',
    (m) => m.updateViewFlow('flow', staleOpt, { title: '' }), 'text'),
  exactFailure('updateViewFlowPart', 'structuredFlow', { address: staleBranch, patch: { title: null } },
    flowArgs('update-view-flow-part', ['--address', staleBranch], ['--patch', { title: null }]), 'address.text',
    (m) => m.updateViewFlowPart('flow', staleBranch, { title: null }), 'text'),
  exactFailure('removeViewFlowPart', 'structuredBoth', { address: staleCatch },
    flowArgs('remove-view-flow-part', ['--address', staleCatch]), 'address.text',
    (m) => m.removeViewFlowPart('flow', staleCatch), 'text'),
  exactFailure('removeViewFlowPart', 'structuredFlow', { address: branchAddress },
    flowArgs('remove-view-flow-part', ['--address', branchAddress]), 'address',
    (m) => m.removeViewFlowPart('flow', branchAddress)),
  exactFailure('moveViewStep', 'structuredFlow', { from: staleMove, to: [4] },
    flowArgs('move-view-step', ['--from', staleMove], ['--to', [4]]), 'from.text',
    (m) => m.moveViewStep('flow', staleMove, [4]), 'text'),
  exactFailure('moveViewStep', 'structuredInvalid', { from: recover, to: [1, 0] },
    flowArgs('move-view-step', ['--from', recover], ['--to', [1, 0]]), 'to',
    (m) => m.moveViewStep('flow', recover, [1, 0])),
  ...(['structuredUnknownColor', 'structuredBackwardChain'] as const).map((model) =>
    exactFailure('moveViewStep', model, { from: recover, to: [1, 0] },
      flowArgs('move-view-step', ['--from', recover], ['--to', [1, 0]]), 'to',
      (m) => m.moveViewStep('flow', recover, [1, 0]))),
  exactFailure('moveViewStep', 'structuredStranded', { from: extract, to: [2] },
    flowArgs('move-view-step', ['--from', extract], ['--to', [2]]), 'from',
    (m) => m.moveViewStep('flow', extract, [2])),
  exactFailure('moveViewStep', 'structuredSuppressed', { from: recover, to: suppressedDestination },
    flowArgs('move-view-step', ['--from', recover], ['--to', suppressedDestination]), 'to',
    (m) => m.moveViewStep('flow', recover, suppressedDestination)),
  exactFailure('moveViewStep', 'structuredFlow', { from: malformedStepAddress, to: [4] },
    flowArgs('move-view-step', ['--from', malformedStepAddress], ['--to', [4]]), 'from.path[1]',
    (m) => m.moveViewStep('flow', malformedStepAddress, [4])),
  exactFailure('moveViewStep', 'structuredFlow', { from: recover, to: malformedDestination },
    flowArgs('move-view-step', ['--from', recover], ['--to', malformedDestination]), 'to[1]',
    (m) => m.moveViewStep('flow', recover, malformedDestination)),
  exactFailure('removeViewStep', 'structuredFlow', { address: malformedStepAddress },
    flowArgs('remove-view-step', ['--address', malformedStepAddress]), 'address.path[1]',
    (m) => m.removeViewStep('flow', malformedStepAddress)),
  exactFailure('removeViewStep', 'structuredFlow', { address: { path: [0], text: 'old step' } },
    flowArgs('remove-view-step', ['--address', { path: [0], text: 'old step' }]), 'address.text',
    (m) => m.removeViewStep('flow', { path: [0], text: 'old step' }), 'text'),
  exactFailure('addViewParallel', 'structuredLoose', { statements: [[0]], steps: [peer] },
    flowArgs('add-view-parallel', ['--statements', [[0]]], ['--steps', [peer]]), 'statements[0]',
    (m) => m.addViewParallel('flow', { statements: [[0]], steps: [peer] })),
  exactFailure('addViewFlow', 'structuredFlow', { path: [4], flow: malformedFlowField },
    flowArgs('add-view-flow', ['--path', [4]], ['--flow', malformedFlowField]), 'flow.parts[0].statements[0].unexpected',
    (m) => m.addViewFlow('flow', [4], malformedFlowField as ViewFlowSpec)),
  exactFailure('addViewFlow', 'structuredFlow', { path: [4], flow: malformedParts },
    flowArgs('add-view-flow', ['--path', [4]], ['--flow', malformedParts]), 'flow.parts',
    (m) => m.addViewFlow('flow', [4], malformedParts as unknown as ViewFlowSpec)),
  exactFailure('addViewFlowPart', 'structuredFlow', { path: [3], part: malformedPart },
    flowArgs('add-view-flow-part', ['--path', [3]], ['--part', malformedPart]), 'part.statements[0]',
    (m) => m.addViewFlowPart('flow', [3], malformedPart as unknown as ViewFlowPartSpec)),
  exactFailure('addViewFlow', 'structuredFlow', { path: [4], flow: { ...authoredFlow, parts: [] } },
    flowArgs('add-view-flow', ['--path', [4]], ['--flow', { ...authoredFlow, parts: [] }]), 'flow.parts',
    (m) => m.addViewFlow('flow', [4], { ...authoredFlow, parts: [] } as ViewFlowSpec)),
  exactFailure('updateViewFlowPart', 'structuredFlow', { address: malformedPartPath, patch: { title: 'New' } },
    flowArgs('update-view-flow-part', ['--address', malformedPartPath], ['--patch', { title: 'New' }]), 'address.path[1]',
    (m) => m.updateViewFlowPart('flow', malformedPartPath, { title: 'New' })),
  exactFailure('updateViewStep', 'structuredFlow', { address: { path: [1, 0] }, patch: [] },
    flowArgs('update-view-step', ['--address', { path: [1, 0] }], ['--patch', []]), 'patch',
    (m) => m.updateViewStep('flow', { path: [1, 0] }, [] as ViewStepPatch)),
  exactFailure('removeViewStep', 'structuredFlow', { address: [] },
    flowArgs('remove-view-step', ['--address', []]), 'address',
    (m) => m.removeViewStep('flow', [] as unknown as ViewStepAddress)),
  ...(['', 'unknown', 'board'] as const).map((id) => exactFailure(
    'addViewFlow', 'structuredFlow', { id, path: [0], flow: authoredFlow },
    ['add-view-flow', '--id', id, ...select('--path', [0]), ...select('--flow', authoredFlow)], 'id',
    (m) => m.addViewFlow(id, [0], authoredFlow),
  )),
  exactFailure('addViewFlow', 'structuredDuplicate', { path: [0], flow: authoredFlow },
    flowArgs('add-view-flow', ['--path', [0]], ['--flow', authoredFlow]), 'id',
    (m) => m.addViewFlow('flow', [0], authoredFlow)),
  exactFailure('addViewFlow', 'structuredFlow', { path: [4], flow: { ...authoredFlow, title: strayTitle } },
    flowArgs('add-view-flow', ['--path', [4]], ['--flow', { ...authoredFlow, title: strayTitle }]), 'flow.title',
    (m) => m.addViewFlow('flow', [4], { ...authoredFlow, title: strayTitle })),
  exactFailure('addViewFlowPart', 'structuredFlow', { path: [2, 1], part: { ...insertedBranch, title: strayTitle } },
    flowArgs('add-view-flow-part', ['--path', [2, 1]], ['--part', { ...insertedBranch, title: strayTitle }]), 'part.title',
    (m) => m.addViewFlowPart('flow', [2, 1], { ...insertedBranch, title: strayTitle })),
  exactFailure('updateViewFlow', 'structuredFlow', { address: optAddress, patch: titlePatch },
    flowArgs('update-view-flow', ['--address', optAddress], ['--patch', titlePatch]), 'patch.title',
    (m) => m.updateViewFlow('flow', optAddress, titlePatch)),
  exactFailure('updateViewFlowPart', 'structuredFlow', { address: branchAddress, patch: titlePatch },
    flowArgs('update-view-flow-part', ['--address', branchAddress], ['--patch', titlePatch]), 'patch.title',
    (m) => m.updateViewFlowPart('flow', branchAddress, titlePatch)),
];

const REJECTIONS: Rejection[] = [
  {
    model: 'metadataOccurrence',
    args: ['edit-metadata-occurrence', '--owner', JSON.stringify(occurrenceOwner), '--edit', JSON.stringify({ ...occurrenceEdit, block: 2 })],
    mutation: { op: 'editMetadataOccurrence', owner: occurrenceOwner, edit: { ...occurrenceEdit, block: 2 } },
    field: 'edit.block', flag: 'edit.block',
  },
  {
    model: 'folders',
    args: ['add-block', '--type', 'model', '--file', 'model.c4', '--folder', 'Ops'],
    mutation: { op: 'addBlock', type: 'model', file: 'model.c4', folder: 'Ops' },
    field: 'folder', flag: 'folder',
  },
  {
    model: 'folders',
    args: ['remove-block', '--type', 'views', '--block', '{"file":"model.c4","index":3}'],
    mutation: { op: 'removeBlock', type: 'views', block: { file: 'model.c4', index: 3 } },
    field: 'block.index', flag: 'block',
  },
  {
    model: 'authoredExtends',
    args: ['update-element-extend', '--fqn', 'app', '--file', 'ext.c4', '--tags', 'updated'],
    mutation: { op: 'updateElementExtend', fqn: 'app', file: 'ext.c4', ...authoredPatch },
    field: 'occurrence', flag: 'occurrence',
  },
  {
    model: 'authoredExtends',
    args: ['remove-element-extend', '--fqn', 'app', '--file', 'ext.c4', '--occurrence', '3'],
    mutation: { op: 'removeElementExtend', ...authoredElement, occurrence: 3 },
    field: 'occurrence', flag: 'occurrence',
  },
  {
    model: 'authoredExtends',
    args: ['update-relationship-extend', '--source', 'app', '--target', 'other', '--match-title', 'calls', ...authoredFlags, '--tags', 'undeclared'],
    mutation: { op: 'updateRelationshipExtend', ...authoredRelation, tags: ['undeclared'] },
    field: 'tags[0]', flag: 'tags[0]',
  },
  {
    model: 'authoredExtends',
    args: ['remove-relationship-extend', '--source', 'app', '--target', 'other', '--match-title', 'calls', '--file', 'ext.c4'],
    mutation: { op: 'removeRelationshipExtend', source: 'app', target: 'other', matchTitle: 'calls', file: 'ext.c4' },
    field: 'occurrence', flag: 'occurrence',
  },
  {
    model: 'authoredExtends',
    args: ['update-deployment-extend', '--node', 'prod', '--file', 'missing.c4', '--occurrence', '2', '--tags', 'updated'],
    mutation: { op: 'updateDeploymentExtend', ...authoredDeployment, file: 'missing.c4', ...authoredPatch },
    field: 'file', flag: 'file',
  },
  {
    model: 'transport',
    args: ['add-import', '--project', 'consumer', '--provider', 'missing', '--name', 'providerRoot'],
    mutation: { op: 'addImport', project: 'missing', name: 'providerRoot' },
    field: 'project', flag: 'provider',
  },
  {
    model: 'transportImport',
    args: ['update-import', '--project', 'consumer', '--provider', 'provider', '--name', 'providerRoot', '--patch', '{"project":"missing"}'],
    mutation: { op: 'updateImport', project: 'provider', name: 'providerRoot', patch: { project: 'missing' } },
    field: 'patch.project', flag: 'patch.project',
  },
  {
    model: 'transportImport',
    args: ['remove-import', '--project', 'consumer', '--provider', 'provider', '--name', 'missing'],
    mutation: { op: 'removeImport', project: 'provider', name: 'missing' },
    field: 'name', flag: 'name',
  },
  {
    model: 'transport',
    args: ['add-library-icon', '--project', 'consumer', '--name', 'tech:postgresql'],
    mutation: { op: 'addLibraryIcon', name: 'tech:postgresql' },
    field: 'name', flag: 'name',
  },
  {
    model: 'transport',
    args: ['remove-library-icon', '--project', 'consumer', '--name', 'tech:missing'],
    mutation: { op: 'removeLibraryIcon', name: 'tech:missing' },
    field: 'name', flag: 'name',
  },
  {
    model: 'transport',
    args: ['rename-library-icon', '--project', 'consumer', '--name', 'tech:missing', '--new-name', 'tech:other'],
    mutation: { op: 'renameLibraryIcon', name: 'tech:missing', newName: 'tech:other' },
    field: 'name', flag: 'name',
  },
  ...FLOW_REJECTIONS,
  { model: 'zones', args: ['rename-element', '--fqn', 'shop.db', '--new-name', '1bad'], mutation: { op: 'renameElement', fqn: 'shop.db', newName: '1bad' }, field: 'newName', flag: 'new-name' },
  { model: 'spec', args: ['move-element', '--fqn', 'other', '--parent', 'nope'], mutation: { op: 'moveElement', fqn: 'other', parent: 'nope' }, field: 'parent', flag: 'parent' },
  { model: 'zones', args: ['add-kind', '--type', 'element', '--name', 'bad name'], mutation: { op: 'addKind', type: 'element', name: 'bad name' }, field: 'name', flag: 'name' },
  ZONE_TAGS('updateKind', { type: 'element', name: 'service', tags: ['nope'] }, ['update-kind', '--type', 'element', '--name', 'service', '--tags', 'nope']),
  { model: 'zones', args: ['add-tag', '--name', '9x'], mutation: { op: 'addTag', name: '9x' }, field: 'name', flag: 'name' },
  { model: 'palette', args: ['update-tag', '--name', 'live', '--color', 'missingInk'], mutation: { op: 'updateTag', name: 'live', color: 'missingInk' }, field: 'color', flag: 'color' },
  { model: 'palette', args: ['add-color', '--name', 'ink', '--value', '#xxxyyy'], mutation: { op: 'addColor', name: 'ink', value: '#xxxyyy' }, field: 'value', flag: 'value' },
  { model: 'palette', args: ['update-color', '--name', 'accent', '--value', 'rgb(256,1,2)'], mutation: { op: 'updateColor', name: 'accent', value: 'rgb(256,1,2)' }, field: 'value', flag: 'value' },
  { model: 'palette', args: ['rename-color', '--name', 'missingInk', '--new-name', 'ink'], mutation: { op: 'renameColor', name: 'missingInk', newName: 'ink' }, field: 'name', flag: 'name' },
  { model: 'palette', args: ['remove-color', '--name', 'missingInk'], mutation: { op: 'removeColor', name: 'missingInk' }, field: 'name', flag: 'name' },
  { model: 'zones', args: ['rename-kind', '--type', 'element', '--name', 'worker', '--new-name', 'a.b'], mutation: { op: 'renameKind', type: 'element', name: 'worker', newName: 'a.b' }, field: 'newName', flag: 'new-name' },
  { model: 'zones', args: ['remove-kind', '--type', 'element', '--name', 'nope'], mutation: { op: 'removeKind', type: 'element', name: 'nope' }, field: 'name', flag: 'name' },
  { model: 'zones', args: ['rename-tag', '--name', 'nope', '--new-name', 'other'], mutation: { op: 'renameTag', name: 'nope', newName: 'other' }, field: 'name', flag: 'name' },
  { model: 'zones', args: ['remove-tag', '--name', 'nope'], mutation: { op: 'removeTag', name: 'nope' }, field: 'name', flag: 'name' },
  { model: 'zones', args: ['add-element-extend', '--fqn', 'nope', '--file', 'model.c4', '--tags', 'internal'], mutation: { op: 'addElementExtend', fqn: 'nope', file: 'model.c4', tags: ['internal'] }, field: 'fqn', flag: 'fqn' },
  ZONE_TAGS('addRelationshipExtend', { source: 'shop.web', target: 'shop.api', file: 'model.c4', tags: ['nope'] }, [
    'add-relationship-extend', '--source', 'shop.web', '--target', 'shop.api', '--file', 'model.c4', '--tags', 'nope',
  ]),
  {
    model: 'zones',
    args: ['update-relationship', '--source', 'shop.web', '--target', 'shop.api', '--style', '{"color":"nocolor"}'],
    mutation: { op: 'updateRelationship', source: 'shop.web', target: 'shop.api', style: { color: 'nocolor' } },
    field: 'style',
    flag: 'style',
  },
  {
    model: 'zones',
    args: ['update-relationship', '--source', 'shop.web', '--target', 'shop.api'],
    mutation: { op: 'updateRelationship', source: 'shop.web', target: 'shop.api' },
    field: null,
    flag: null,
  },
  { model: 'flows', args: ['add-view', '--id', 'bad id', '--type', 'element'], mutation: { op: 'addView', id: 'bad id', type: 'element' }, field: 'id', flag: 'id' },
  { model: 'zones', args: ['add-deployment-node', '--name', 'vm4', '--kind', 'nokind'], mutation: { op: 'addDeploymentNode', name: 'vm4', kind: 'nokind' }, field: 'kind', flag: 'kind' },
  {
    model: 'zones',
    args: ['update-deployment-node', '--id', 'prod.eu.vm2', '--style', '{"color":"nocolor"}'],
    mutation: { op: 'updateDeploymentNode', id: 'prod.eu.vm2', style: { color: 'nocolor' } },
    field: 'style',
    flag: 'style',
  },
  { model: 'zones', args: ['remove-deployment-node', '--id', 'nope'], mutation: { op: 'removeDeploymentNode', id: 'nope' }, field: 'id', flag: 'id' },
  { model: 'zones', args: ['add-deployment-instance', '--node', 'prod.eu.vm2', '--element', 'nope'], mutation: { op: 'addDeploymentInstance', node: 'prod.eu.vm2', element: 'nope' }, field: 'element', flag: 'element' },
  ZONE_TAGS('updateDeploymentInstance', { id: 'prod.eu.vm1.api', tags: ['nope'] }, ['update-deployment-instance', '--id', 'prod.eu.vm1.api', '--tags', 'nope']),
  { model: 'zones', args: ['remove-deployment-instance', '--id', 'nope'], mutation: { op: 'removeDeploymentInstance', id: 'nope' }, field: 'id', flag: 'id' },
  {
    model: 'zones',
    args: ['add-deployment-relationship', '--source', '{"id":"nope"}', '--target', '{"id":"prod.eu.vm1.db"}'],
    mutation: { op: 'addDeploymentRelationship', source: { id: 'nope' }, target: DB },
    field: 'source',
    flag: 'source',
  },
  ZONE_TAGS('updateDeploymentRelationship', { source: API, target: DB, tags: ['nope'] }, [
    'update-deployment-relationship', '--source', '{"id":"prod.eu.vm1.api"}', '--target', '{"id":"prod.eu.vm1.db"}', '--tags', 'nope',
  ]),
  {
    model: 'zones',
    args: ['remove-deployment-relationship', '--source', '{"id":"prod.eu.vm2"}', '--target', '{"id":"prod.eu.vm1"}', '--match-kind', 'nokind'],
    mutation: { op: 'removeDeploymentRelationship', source: VM2, target: VM1, matchKind: 'nokind' },
    field: 'source',
    flag: 'source',
  },
  {
    model: 'zones',
    args: ['add-deployment-extend', '--node', 'prod.eu.vm2', '--file', 'nofile.c4', '--tags', 'internal'],
    mutation: { op: 'addDeploymentExtend', node: 'prod.eu.vm2', file: 'nofile.c4', tags: ['internal'] },
    field: 'file',
    flag: 'file',
  },
  {
    model: 'zones',
    args: ['remove-deployment-extend', '--node', 'prod.eu', '--file', 'ext/eu.c4', '--occurrence', '0'],
    mutation: { op: 'removeDeploymentExtend', node: 'prod.eu', file: 'ext/eu.c4', occurrence: 0 },
    field: 'occurrence',
    flag: 'occurrence',
  },
  // A number of more than one digit: decoded as 12 and rejected by the library (one block), as in apply.
  {
    model: 'zones',
    args: ['remove-deployment-extend', '--node', 'prod.eu', '--file', 'ext/eu.c4', '--occurrence', '12'],
    mutation: { op: 'removeDeploymentExtend', node: 'prod.eu', file: 'ext/eu.c4', occurrence: 12 },
    field: 'occurrence',
    flag: 'occurrence',
  },
  { model: 'flows', args: ['update-view', '--id', 'nope', '--title', 'x'], mutation: { op: 'updateView', id: 'nope', title: 'x' }, field: 'id', flag: 'id' },
  {
    model: 'flows',
    args: ['add-view-rule', '--id', 'landing', '--rule', '{"kind":"bogus","expression":"x"}'],
    mutation: { op: 'addViewRule', id: 'landing', rule: { kind: 'bogus', expression: 'x' } },
    field: 'rule',
    flag: 'rule',
  },
  {
    model: 'flows',
    args: ['add-view-rule', '--id', 'landing', '--rule', '{"kind":"includeAncestors","value":true}'],
    mutation: { op: 'addViewRule', id: 'landing', rule: { kind: 'includeAncestors', value: true } },
    field: 'rule.kind',
    flag: 'rule.kind',
  },
  { model: 'rules', args: ['update-view', '--id', 'v', '--order', '-1'], mutation: { op: 'updateView', id: 'v', order: -1 }, field: 'order', flag: 'order' },
  {
    model: 'rules',
    args: ['move-view-rule', '--id', 'v', '--from', '{"index":1}', '--to', '[9]'],
    mutation: { op: 'moveViewRule', id: 'v', from: { index: 1 }, to: [9] },
    field: 'to',
    flag: 'to',
  },
  {
    model: 'rules',
    args: ['move-view-rule', '--id', 'v', '--from', '{"path":[7]}', '--to', '[0]'],
    mutation: { op: 'moveViewRule', id: 'v', from: { path: [7] }, to: [0] },
    field: 'from.path',
    flag: 'from.path',
  },
  ...(
    [
      ['an RS violation', 2, '{"kind":"rank","targets":"api, cloud.db"}', { kind: 'rank', targets: 'api, cloud.db' }, 'patch.targets'],
      ['a GR violation', 3, '{"kind":"globalPredicate","name":"dg"}', { kind: 'globalPredicate', name: 'dg' }, 'patch.name'],
      ['a predicate rule', 0, '{"kind":"style","notation":"x"}', { kind: 'style', notation: 'x' }, 'patch.kind'],
      ['a bad color', 1, '{"kind":"style","style":{"color":"nocolor"}}', { kind: 'style', style: { color: 'nocolor' } }, 'patch.style.color'],
    ] as const
  ).map(
    ([, index, json, patch, field]): Rejection => ({
      model: 'rules',
      args: ['update-view-rule', '--id', 'v', '--address', `{"index":${index}}`, '--patch', json],
      mutation: { op: 'updateViewRule', id: 'v', address: { index }, patch },
      field,
      flag: field,
    }),
  ),
  {
    model: 'flows',
    args: ['replace-view-rule', '--id', 'platform', '--address', '{"index":9}', '--rule', '{"kind":"exclude","expression":"mailer"}'],
    mutation: { op: 'replaceViewRule', id: 'platform', address: { index: 9 }, rule: { kind: 'exclude', expression: 'mailer' } },
    field: 'address',
    flag: 'address',
  },
  {
    model: 'flows',
    args: ['remove-view-rule', '--id', 'platform', '--address', '{"index":-1}'],
    mutation: { op: 'removeViewRule', id: 'platform', address: { index: -1 } },
    field: 'address',
    flag: 'address',
  },
  {
    model: 'blocks',
    args: ['update-views-block', '--block', '{"file":"nope.c4","index":0}', '--folder', 'Main'],
    mutation: { op: 'updateViewsBlock', block: { file: 'nope.c4', index: 0 }, folder: 'Main' },
    field: 'block',
    flag: 'block',
  },
  {
    model: 'blocks',
    args: ['add-views-block-style', '--block', BLOCK_JSON, '--rule', '{"kind":"include","expression":"app"}'],
    mutation: { op: 'addViewsBlockStyle', block: BLOCK, rule: { kind: 'include', expression: 'app' } },
    field: 'rule.kind',
    flag: 'rule.kind',
  },
  {
    model: 'blocks',
    args: ['update-views-block-style', '--block', BLOCK_JSON, '--address', '{"index":0}', '--patch', '{"kind":"style","style":{"color":"nocolor"}}'],
    mutation: { op: 'updateViewsBlockStyle', block: BLOCK, address: { index: 0 }, patch: { kind: 'style', style: { color: 'nocolor' } } },
    field: 'patch.style.color',
    flag: 'patch.style.color',
  },
  {
    model: 'blocks',
    args: ['remove-views-block-style', '--block', BLOCK_JSON, '--address', '{"index":9}'],
    mutation: { op: 'removeViewsBlockStyle', block: BLOCK, address: { index: 9 } },
    field: 'address',
    flag: 'address',
  },
  {
    model: 'blocks',
    args: ['add-global-predicate-group', '--name', 'pg', '--predicates', '[]'],
    mutation: { op: 'addGlobalPredicateGroup', name: 'pg', predicates: [] },
    field: 'predicates',
    flag: 'predicates',
  },
  {
    model: 'blocks',
    args: ['add-global-dynamic-predicate-group', '--name', 'dg', '--predicates', '[{"kind":"exclude","expression":"app"}]'],
    mutation: { op: 'addGlobalDynamicPredicateGroup', name: 'dg', predicates: [{ kind: 'exclude', expression: 'app' }] },
    field: 'predicates',
    flag: 'predicates',
  },
  {
    model: 'blocks',
    args: ['add-global-style', '--name', 'hot', '--targets', 'app'],
    mutation: { op: 'addGlobalStyle', name: 'hot', targets: 'app' },
    field: 'name',
    flag: 'name',
  },
  {
    model: 'blocks',
    args: ['add-global-style-group', '--name', 'a.b', '--styles', '[{"kind":"style","targets":"app"}]'],
    mutation: { op: 'addGlobalStyleGroup', name: 'a.b', styles: [{ kind: 'style', targets: 'app' }] },
    field: 'name',
    flag: 'name',
  },
  {
    model: 'groups',
    args: ['update-global-style', '--name', 'nope', '--patch', '{"notation":"x"}'],
    mutation: { op: 'updateGlobalStyle', name: 'nope', patch: { notation: 'x' } },
    field: 'name',
    flag: 'name',
  },
  {
    model: 'groups',
    args: ['add-global-rule', '--type', 'styleGroup', '--name', 'sg', '--rule', '{"kind":"include","expression":"app"}'],
    mutation: { op: 'addGlobalRule', type: 'styleGroup', name: 'sg', rule: { kind: 'include', expression: 'app' } },
    field: 'rule.kind',
    flag: 'rule.kind',
  },
  {
    model: 'groups',
    args: ['update-global-rule', '--type', 'bogus', '--name', 'pg', '--address', '{"index":0}', '--rule', '{"kind":"include","expression":"app"}'],
    mutation: { op: 'updateGlobalRule', type: 'bogus', name: 'pg', address: { index: 0 }, rule: { kind: 'include', expression: 'app' } },
    field: 'type',
    flag: 'type',
  },
  {
    model: 'groups',
    args: ['remove-global-rule', '--type', 'styleGroup', '--name', 'sg', '--address', '{"index":0}'],
    mutation: { op: 'removeGlobalRule', type: 'styleGroup', name: 'sg', address: { index: 0 } },
    field: 'address',
    flag: 'address',
  },
  // lc4m-64 row 31: a stale guard of a nested address, named by its nested flag.
  {
    model: 'items',
    args: ['add-view-rule-item', '--id', 'v', '--rule', '{"index":0}', '--item', 'cloud', '--before', '{"index":1,"text":"cloud.api"}'],
    mutation: { op: 'addViewRuleItem', id: 'v', rule: { index: 0 }, item: 'cloud', before: { index: 1, text: 'cloud.api' } },
    field: 'before.text',
    flag: 'before.text',
  },
  {
    model: 'items',
    args: ['update-view-rule-item', '--id', 'v', '--address', '{"index":0,"item":{"index":1,"text":"cloud.api"}}', '--patch', '{"expression":"cloud"}'],
    mutation: { op: 'updateViewRuleItem', id: 'v', address: { index: 0, item: { index: 1, text: 'cloud.api' } }, patch: { expression: 'cloud' } },
    field: 'address.item.text',
    flag: 'address.item.text',
  },
  {
    model: 'items',
    args: ['remove-view-rule-item', '--id', 'v', '--address', '{"index":0,"item":{"index":0,"text":"cloud.db"}}'],
    mutation: { op: 'removeViewRuleItem', id: 'v', address: { index: 0, item: { index: 0, text: 'cloud.db' } } },
    field: 'address.item.text',
    flag: 'address.item.text',
  },
  {
    model: 'items',
    args: ['add-global-rule-item', '--type', 'predicateGroup', '--name', 'pg', '--rule', '{"index":0}', '--item', 'cloud', '--before', '{"index":0,"text":"cloud.db"}'],
    mutation: { op: 'addGlobalRuleItem', type: 'predicateGroup', name: 'pg', rule: { index: 0 }, item: 'cloud', before: { index: 0, text: 'cloud.db' } },
    field: 'before.text',
    flag: 'before.text',
  },
  {
    model: 'items',
    args: ['update-global-rule-item', '--type', 'dynamicPredicateGroup', '--name', 'dg', '--address', '{"index":0,"item":{"index":0,"text":"cloud.db"}}', '--patch', '{"expression":"cloud"}'],
    mutation: { op: 'updateGlobalRuleItem', type: 'dynamicPredicateGroup', name: 'dg', address: { index: 0, item: { index: 0, text: 'cloud.db' } }, patch: { expression: 'cloud' } },
    field: 'address.item.text',
    flag: 'address.item.text',
  },
  {
    model: 'items',
    args: ['remove-global-rule-item', '--type', 'predicateGroup', '--name', 'pg', '--address', '{"index":0,"item":{"index":1,"text":"cloud.api"}}'],
    mutation: { op: 'removeGlobalRuleItem', type: 'predicateGroup', name: 'pg', address: { index: 0, item: { index: 1, text: 'cloud.api' } } },
    field: 'address.item.text',
    flag: 'address.item.text',
  },
  // lc4m-64 row 43: a stale guard of a nested target address, and a malformed `at`, named by their nested flags.
  {
    model: 'targets',
    args: ['add-view-rule-target', '--id', 'v', '--rule', '{"index":1}', '--target', 'cloud', '--before', '{"index":0,"text":"cloud.db"}'],
    mutation: { op: 'addViewRuleTarget', id: 'v', rule: { index: 1 }, target: 'cloud', before: { index: 0, text: 'cloud.db' } },
    field: 'before.text',
    flag: 'before.text',
  },
  {
    model: 'targets',
    args: ['remove-view-rule-target', '--id', 'v', '--address', '{"index":1,"target":{"index":1,"text":"cloud.api"}}'],
    mutation: { op: 'removeViewRuleTarget', id: 'v', address: { index: 1, target: { index: 1, text: 'cloud.api' } } },
    field: 'address.target.text',
    flag: 'address.target.text',
  },
  {
    model: 'targets',
    args: ['add-views-block-style-target', '--block', '{"file":"model.c4","index":0}', '--style', '{"index":0}', '--target', 'cloud', '--before', '{"index":1,"text":"cloud.api"}'],
    mutation: { op: 'addViewsBlockStyleTarget', block: { file: 'model.c4', index: 0 }, style: { index: 0 }, target: 'cloud', before: { index: 1, text: 'cloud.api' } },
    field: 'before.text',
    flag: 'before.text',
  },
  {
    model: 'targets',
    args: ['update-views-block-style-target', '--block', '{"file":"model.c4","index":0}', '--address', '{"index":0,"target":{"index":0,"text":"cloud.db"}}', '--target', 'cloud'],
    mutation: { op: 'updateViewsBlockStyleTarget', block: { file: 'model.c4', index: 0 }, address: { index: 0, target: { index: 0, text: 'cloud.db' } }, target: 'cloud' },
    field: 'address.target.text',
    flag: 'address.target.text',
  },
  {
    model: 'targets',
    args: ['remove-global-target', '--type', 'style', '--name', 'gs', '--address', '{"target":{"index":2}}'],
    mutation: { op: 'removeGlobalTarget', type: 'style', name: 'gs', address: { target: { index: 2 } } },
    field: 'address.target.index',
    flag: 'address.target.index',
  },
  {
    model: 'targets',
    args: ['update-view-rule-target', '--id', 'v', '--address', '{"index":1,"target":{"index":0,"text":"cloud.db"}}', '--target', 'cloud'],
    mutation: { op: 'updateViewRuleTarget', id: 'v', address: { index: 1, target: { index: 0, text: 'cloud.db' } }, target: 'cloud' },
    field: 'address.target.text',
    flag: 'address.target.text',
  },
  {
    model: 'targets',
    args: ['remove-views-block-style-target', '--block', '{"file":"model.c4","index":0}', '--address', '{"index":0,"target":{"index":1,"text":"cloud.api"}}'],
    mutation: { op: 'removeViewsBlockStyleTarget', block: { file: 'model.c4', index: 0 }, address: { index: 0, target: { index: 1, text: 'cloud.api' } } },
    field: 'address.target.text',
    flag: 'address.target.text',
  },
  {
    model: 'targets',
    args: ['add-global-target', '--type', 'styleGroup', '--name', 'sg', '--at', '{"text":"style cloud"}', '--target', 'cloud.db'],
    mutation: { op: 'addGlobalTarget', type: 'styleGroup', name: 'sg', at: { text: 'style cloud' }, target: 'cloud.db' },
    field: 'at.index',
    flag: 'at.index',
  },
  {
    model: 'targets',
    args: ['update-global-target', '--type', 'style', '--name', 'gs', '--address', '{"target":{"index":0,"text":"cloud.db"}}', '--target', 'cloud'],
    mutation: { op: 'updateGlobalTarget', type: 'style', name: 'gs', address: { target: { index: 0, text: 'cloud.db' } }, target: 'cloud' },
    field: 'address.target.text',
    flag: 'address.target.text',
  },
  {
    model: 'groups',
    args: ['rename-global', '--type', 'styleGroup', '--name', 'sg', '--new-name', 'hot'],
    mutation: { op: 'renameGlobal', type: 'styleGroup', name: 'sg', newName: 'hot' },
    field: 'newName',
    flag: 'new-name',
  },
  {
    // lc4m-59 R028: `landing` is declared in platform.c4.
    model: 'flows',
    args: ['rename-view', '--id', 'delivery', '--new-id', 'landing'],
    mutation: { op: 'renameView', id: 'delivery', newId: 'landing' },
    field: 'newId',
    flag: 'new-id',
  },
  {
    // lc4m-59 R040: `landing` is declared in platform.c4.
    model: 'flows',
    args: ['move-view', '--id', 'landing', '--file', 'platform.c4'],
    mutation: { op: 'moveView', id: 'landing', file: 'platform.c4' },
    field: 'file',
    flag: 'file',
  },
  {
    model: 'groups',
    args: ['remove-global', '--type', 'predicateGroup', '--name', 'pg'],
    mutation: { op: 'removeGlobal', type: 'predicateGroup', name: 'pg' },
    field: 'name',
    flag: 'name',
  },
  {
    model: 'groups',
    args: ['remove-global', '--type', 'styleGroup', '--name', 'sg'],
    mutation: { op: 'removeGlobal', type: 'styleGroup', name: 'sg' },
    field: 'name',
    flag: 'name',
  },
  { model: 'flows', args: ['remove-view', '--id', 'nope'], mutation: { op: 'removeView', id: 'nope' }, field: 'id', flag: 'id' },
  {
    model: 'flows',
    args: ['add-view-step', '--id', 'delivery', '--step', '{"source":"nope","target":"mailer"}'],
    mutation: { op: 'addViewStep', id: 'delivery', step: { source: 'nope', target: 'mailer' } },
    field: 'step',
    flag: 'step',
  },
  {
    model: 'flows',
    args: ['update-view-step', '--id', 'delivery', '--address', '{"path":[9]}', '--patch', '{"title":"x"}'],
    mutation: { op: 'updateViewStep', id: 'delivery', address: { path: [9] }, patch: { title: 'x' } },
    field: 'address',
    flag: 'address',
  },
  {
    model: 'flows',
    args: ['move-view-step', '--id', 'delivery', '--from', '{"path":[0]}', '--to', '[9]'],
    mutation: { op: 'moveViewStep', id: 'delivery', from: { path: [0] }, to: [9] },
    field: 'to',
    flag: 'to',
  },
  {
    model: 'flows',
    args: ['remove-view-step', '--id', 'delivery', '--address', '{"path":[9]}'],
    mutation: { op: 'removeViewStep', id: 'delivery', address: { path: [9] } },
    field: 'address',
    flag: 'address',
  },
  {
    model: 'flows',
    args: ['add-view-parallel', '--id', 'delivery', '--statements', '[[9]]'],
    mutation: { op: 'addViewParallel', id: 'delivery', statements: [[9]] },
    field: 'statements',
    flag: 'statements',
  },
];

describe("row 11: a rejected generated command names the flag with apply's detail and writes nothing", SLOW, () => {
  it('TC-051 every legacy generated command has a rejection case', () => {
    expect(new Set(REJECTIONS.map((r) => r.args[0]))).toEqual(new Set(CASES.map((c) => c.args[0])));
  });

  it.each(REJECTIONS.filter((r) => !r.direct).flatMap((r) => [false, true].map((json) => [`${r.args.join(' ')}${json ? ' --json' : ''}`, r, json] as const)))(
    '%s',
    async (_, r, json) => {
      const apply = await runApply(r.model, r.mutation);
      expect(apply.code).toBe(1);
      const command = await runCommand(r.model, json ? [...r.args, '--json'] : r.args);
      expect(command.code).toBe(1);
      expect(command.stdout).toBe('');
      expect(command.files).toEqual(modelFiles(r.model));
      expect(command.stderr).toBe(translated(apply.stderr, r.field, r.flag));
      if (r.model === 'authoredExtends') {
        expect(apply.files).toEqual(modelFiles(r.model));
        expect(apply.stderr).toContain('mutations[0].' + r.field + ':');
        expect(command.stderr).toContain('--' + r.flag + ':');
      }
      if (r.model === 'palette' && r.field === 'value') {
        expect(apply.stderr).toContain('mutations[0].value:');
        expect(command.stderr).toContain('--value:');
      }
    },
  );
});

// ---------------------------------------------------------------------------
// Row 12: --output
// ---------------------------------------------------------------------------

describe('strict flow rejection across direct, batch and standalone operations', SLOW, () => {
  const prefix = { op: 'updateView', id: 'board', title: 'Prefix ran' };
  const sentinel = { 'keep.txt': 'Previously written output\n' };

  function expectRejectedAt(result: Run, field: string): void {
    expect(result.code).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr.startsWith('Error: ' + field + ': '), result.stderr).toBe(true);
  }

  it.each([
    ['add-view-chain', ['--chain', '--path']],
    ['add-view-chain-segment', ['--address', '--at', '--segment']],
    ['remove-view-chain-segment', ['--address']],
    ['add-view', ['--steps']],
    ['move-view-flow-part', ['--from', '--to']],
  ] as const)('lists the authored input flags for %s', async (command, flags) => {
    const result = await run([command, '--help']);
    expect(result.code).toBe(0);
    for (const flag of flags) expect(result.stdout).toContain(flag + ' ');
  });

  it.each(FLOW_REJECTIONS.map((r) => [r.model + ' ' + r.args.join(' '), r] as const))('%s', async (_, r) => {
    const input = modelFiles(r.model);
    const direct = r.direct!;
    const m = LikeC4Mutator.fromFiles(input);
    let error: unknown;
    try {
      direct.call(m);
    } catch (failure) {
      error = failure;
    }
    expect(error).toBeInstanceOf(InvalidWriteError);
    expect(error).toHaveProperty('field', direct.field);
    expect(m.serialize()).toEqual(input);

    const root = mkdtempSync(join(tmpdir(), 'likec4-flow-rejection-'));
    const dir = workspace(r.model);
    try {
      const mutations = join(root, 'mutations.json');
      const preview = join(root, 'prefix-output');
      const output = join(root, 'existing-output');
      mkdirSync(output);
      writeFileSync(join(output, 'keep.txt'), sentinel['keep.txt']);
      const apply = ['apply', '--dir', dir, '--mutations', mutations];
      const [command, ...flags] = r.args;
      const standalone = [command!, '--dir', dir, ...flags];
      writeFileSync(mutations, JSON.stringify({ mutations: [prefix] }));
      const control = await run([...apply, '--output', preview]);
      expect(control.code).toBe(0);
      expect(control.stderr).toBe('');
      expect(readTree(preview)['model.c4']).toContain("title 'Prefix ran'");
      expect(readTree(dir)).toEqual(input);

      writeFileSync(mutations, JSON.stringify({ mutations: [prefix, r.mutation] }));
      for (const [flags, expectedField] of [
        [[...apply, '--in-place'], 'mutations[1].' + r.field],
        [[...apply, '--output', output], 'mutations[1].' + r.field],
        [standalone, '--' + r.flag],
        [[...standalone, '--json', '--output', output], '--' + r.flag],
      ] as const) {
        const result = await run(flags);
        expectRejectedAt(result, expectedField);
        if (r.sameDetail) expect(result.stderr.trimEnd()).toBe('Error: ' + expectedField + ': ' + (error as InvalidWriteError).detail);
        expect(readTree(dir)).toEqual(input);
        expect(readTree(output)).toEqual(sentinel);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('reports a later malformed flow operation before loading source or running a runtime-invalid prefix', async () => {
    const runtimeFailure = { op: 'addViewFlow', id: 'unknown', path: [0], flow: authoredFlow };
    const malformedChains = [
      { value: { segments: [{ target: 'db' }, { target: 'ext' }] }, field: 'segments[0].source' },
      { value: { segments: [CHAIN.segments[0], { target: 'ext', unexpected: true }] }, field: 'segments[1].unexpected' },
    ];
    const nestedChainShapes = malformedChains.flatMap(({ value, field }) => {
      const flow = { keyword: 'alt', parts: [{ keyword: 'when', statements: [peer, value] }] };
      const part = { keyword: 'when', statements: [value] };
      return [
        { mutation: { op: 'addViewFlow', path: [4], flow }, field: 'flow.parts[0].statements[1].' + field,
          args: flowArgs('add-view-flow', ['--path', [4]], ['--flow', flow]) },
        { mutation: { op: 'addViewFlowPart', path: [2, 0], part }, field: 'part.statements[0].' + field,
          args: flowArgs('add-view-flow-part', ['--path', [2, 0]], ['--part', part]) },
      ];
    });
    const newShapes = [
      ...nestedChainShapes,
      { mutation: { op: 'addViewChain', chain: emptyChain }, field: 'chain.segments',
        args: flowArgs('add-view-chain', ['--chain', emptyChain]) },
      { mutation: { op: 'addViewChainSegment', address: hopAddress, at: 1, segment: hopInput }, field: 'address.segment',
        args: flowArgs('add-view-chain-segment', ['--address', hopAddress], ['--at', 1], ['--segment', hopInput]) },
      { mutation: { op: 'addViewChainSegment', address: { path: [0] }, at: 'bad', segment: hopInput }, field: 'at',
        args: ['add-view-chain-segment', '--id', 'flow', ...select('--address', { path: [0] }), '--at', 'bad', ...select('--segment', hopInput)] },
      { mutation: { op: 'removeViewChainSegment', address: { path: [0] } }, field: 'address.segment',
        args: flowArgs('remove-view-chain-segment', ['--address', { path: [0] }]) },
      { mutation: { op: 'addView', id: 'initialized', type: 'dynamic', steps: null }, field: 'steps',
        args: ['add-view', '--id', 'initialized', '--type', 'dynamic', '--steps', 'null'] },
      { mutation: { op: 'addView', id: 'initialized', type: 'element', steps: [] }, field: 'steps',
        args: ['add-view', '--id', 'initialized', '--type', 'element', '--steps', '[]'] },
      { mutation: { op: 'moveViewFlowPart', from: malformedPartPath, to: [2, 1] }, field: 'from.path[1]',
        args: flowArgs('move-view-flow-part', ['--from', malformedPartPath], ['--to', [2, 1]]) },
      { mutation: { op: 'moveViewFlowPart', from: branchAddress, to: malformedDestination }, field: 'to[1]',
        args: flowArgs('move-view-flow-part', ['--from', branchAddress], ['--to', malformedDestination]) },
    ];
    const malformed = [
      [{ op: 'addViewFlow', path: malformedDestination, flow: authoredFlow }, 'path[1]'],
      [{ op: 'addViewFlow', path: [4], flow: malformedFlowField }, 'flow.parts[0].statements[0].unexpected'],
      [{ op: 'addViewFlow', path: [4], flow: { keyword: 'alt', title: 3, parts: [{ keyword: 'when', statements: [peer] }] } }, 'flow.title'],
      [{ op: 'addViewFlowPart', path: [3], part: malformedPart }, 'part.statements[0]'],
      [{ op: 'updateViewFlow', address: malformedPartPath, patch: { title: 'New' } }, 'address.path[1]'],
      [{ op: 'updateViewFlow', address: optAddress, patch: { title: { txt: 'wrong type' } } }, 'patch.title'],
      [{ op: 'updateViewFlow', address: optAddress, patch: titlePatch }, 'patch.title'],
      [{ op: 'updateViewFlowPart', address: branchAddress, patch: [] }, 'patch'],
      [{ op: 'removeViewFlowPart', address: malformedPartPath }, 'address.path[1]'],
      [{ op: 'addViewStep', step: null }, 'step'],
      [{ op: 'addViewStep', step: { target: peer.target } }, 'step.source'],
      [{ op: 'addViewStep', step: { ...peer, unexpected: true } }, 'step.unexpected'],
      [{ op: 'updateViewStep', address: { path: [1, 0] }, patch: [] }, 'patch'],
      [{ op: 'addViewParallel', steps: [peer, { ...peer, target: null }] }, 'steps[1].target'],
      // The view identity operations check their fields' form before anything runs too.
      [{ op: 'addView', type: 'element', tags: 't' }, 'tags'],
      [{ op: 'addView', type: 'element', links: 'x' }, 'links'],
      [{ op: 'addView', id: 'a.b', type: 'element' }, 'id'],
      [{ op: 'addView', type: 'element', tags: ['bad tag'] }, 'tags[0]'],
      [{ op: 'addView', type: 'element', links: [{ url: 'not a url' }] }, 'links[0].url'],
      [{ op: 'addView', type: 'element', variant: 'diagram' }, 'variant'],
      [{ op: 'updateView', target: 5 }, 'target'],
      [{ op: 'updateView', extends: 5 }, 'extends'],
      [{ op: 'updateView', type: 'bogus' }, 'type'],
      [{ op: 'renameView', newId: 'a.b' }, 'newId'],
      [{ op: 'moveView', file: 5 }, 'file'],
      [{ op: 'moveView', file: 'x.c4', folder: 'a\nb' }, 'folder'],
    ] as const;
    const root = mkdtempSync(join(tmpdir(), 'likec4-flow-form-order-'));
    const dir = workspace('structuredFlow');
    const input = modelFiles('structuredFlow');
    try {
      const mutations = join(root, 'mutations.json');
      const apply = (source: string) => run(['apply', '--dir', source, '--mutations', mutations, '--in-place']);
      writeFileSync(mutations, JSON.stringify({ mutations: [runtimeFailure] }));
      expectRejectedAt(await apply(dir), 'mutations[0].id');

      for (const [mutation, field] of malformed) {
        writeFileSync(mutations, JSON.stringify({ mutations: [runtimeFailure, { id: 'flow', ...mutation }] }));
        expectRejectedAt(await apply(dir), 'mutations[1].' + field);
        expect(readTree(dir)).toEqual(input);
      }

      const [badPath, field] = malformed[0];
      writeFileSync(mutations, JSON.stringify({ mutations: [runtimeFailure, { id: 'flow', ...badPath }] }));
      expectRejectedAt(await apply(join(root, 'missing-source')), 'mutations[1].' + field);
      const missing = join(root, 'missing-source');
      for (const { mutation, field, args: [command, ...flags] } of newShapes) {
        writeFileSync(mutations, JSON.stringify({ mutations: [runtimeFailure, { id: 'flow', ...mutation }] }));
        expectRejectedAt(await apply(dir), 'mutations[1].' + field);
        expectRejectedAt(await apply(missing), 'mutations[1].' + field);
        expectRejectedAt(await run([command!, '--dir', missing, ...flags]), '--' + field);
        expect(readTree(dir)).toEqual(input);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('keeps omitted titles in both retitle commands and their batch mutations', async () => {
    const input = modelFiles('structuredFlow');
    const m = LikeC4Mutator.fromFiles(input);
    expect(m.updateViewFlow('flow', optAddress, {}).changedFiles).toEqual([]);
    expect(m.updateViewFlowPart('flow', branchAddress, {}).changedFiles).toEqual([]);
    expect(m.serialize()).toEqual(input);
    const apply = await runApply('structuredFlow', [
      { op: 'updateViewFlow', id: 'flow', address: optAddress, patch: {} },
      { op: 'updateViewFlowPart', id: 'flow', address: branchAddress, patch: {} },
    ]);
    expect(apply.code).toBe(0);
    expect(apply.stdout).toBe('Applied 2 mutation(s) successfully\n');
    expect(apply.stderr).toBe('');
    expect(apply.files).toEqual(input);
    for (const [op, command, address] of [
      ['updateViewFlow', 'update-view-flow', optAddress], ['updateViewFlowPart', 'update-view-flow-part', branchAddress],
    ] as const) {
      const result = await runCommand('structuredFlow', [...flowArgs(command, ['--address', address], ['--patch', {}]), '--json']);
      expect(result.code).toBe(0);
      expect(result.stderr).toBe('');
      expect(JSON.parse(result.stdout)).toEqual({ operation: op, result: { changedFiles: [] } });
      expect(result.files).toEqual(input);
    }
  });
});

describe('moving flow parts through the CLI and apply (rows 48–49)', SLOW, () => {
  it('prints cleanup before the batch summary in mutation order', async () => {
    const result = await runApply('movedBranches', [
      { op: 'moveViewFlowPart', id: 'flow', from: { path: [1, 0] }, to: [2, 1] },
      { op: 'moveViewFlowPart', id: 'flow', from: { path: [0, 0] }, to: [1, 2] },
    ]);
    const expected = { 'model.c4': flowModel(alternative(MOVE_TARGET, MOVE_BRANCH_TWO, MOVE_BRANCH_ONE)) };
    expect(result).toEqual({ files: expected, code: 0, stderr: '',
      stdout: [cleanupMove([1]), cleanupMove([0]), 'Applied 2 mutation(s) successfully', ''].join('\n') });
    expect(LikeC4Mutator.fromFiles(result.files).getView('flow')?.steps).toMatchObject([
      { keyword: 'alt', flow: { parts: [{ title: 'Target' }, { title: 'Two' }, { title: 'One' }] } },
    ]);
  });

  it('reports an adjacent-boundary move as a no-op in every channel', async () => {
    const source = modelFiles('structuredFlow');
    const m = LikeC4Mutator.fromFiles(source);
    const from = branchAddress;
    const to = [2, 1];
    expect(m.moveViewFlowPart('flow', from, to)).toEqual({ changedFiles: [] });
    expect(m.serialize()).toEqual(source);
    const args = flowArgs('move-view-flow-part', ['--from', from], ['--to', to]);
    const apply = await runApply('structuredFlow', { op: 'moveViewFlowPart', id: 'flow', from, to });
    const standalone = await runCommand('structuredFlow', args);
    const json = await runCommand('structuredFlow', [...args, '--json']);
    expect(apply).toEqual({ code: 0, stderr: '', stdout: 'Applied 1 mutation(s) successfully\n', files: source });
    expect(standalone).toEqual({ code: 0, stderr: '', stdout: 'moveViewFlowPart: done\n', files: source });
    expect(json).toMatchObject({ code: 0, stderr: '', files: source });
    expect(JSON.parse(json.stdout)).toEqual({ operation: 'moveViewFlowPart', result: { changedFiles: [] } });
  });
});

describe('row 12: a generated command with --output writes every loaded file there and leaves --dir unchanged', SLOW, () => {
  it('update-view --output on a directory holding a .likec4 file', async () => {
    /** The flows model with `platform.c4` as `platform.likec4`. */
    const mixed = (): string => {
      const dir = workspace('flows');
      renameSync(join(dir, 'platform.c4'), join(dir, 'platform.likec4'));
      return dir;
    };
    const dir = mixed();
    const before = readTree(dir);
    expect(Object.keys(before)).toContain('platform.likec4');
    const out = mkdtempSync(join(tmpdir(), 'likec4-mutator-operation-out-'));
    const command = await run(['update-view', '--dir', dir, '--id', 'landing', '--title', 'T', '--output', out]);
    expect(command.stderr).toBe('');
    expect(command.code).toBe(0);
    expect(readTree(dir)).toEqual(before);

    const applyDir = mixed();
    const applyOut = mkdtempSync(join(tmpdir(), 'likec4-mutator-operation-out-'));
    const mutations = join(mkdtempSync(join(tmpdir(), 'likec4-mutator-operation-mutations-')), 'mutations.json');
    writeFileSync(mutations, JSON.stringify({ mutations: [{ op: 'updateView', id: 'landing', title: 'T' }] }), 'utf-8');
    const apply = await run(['apply', '--dir', applyDir, '--mutations', mutations, '--output', applyOut]);
    expect(apply.code, apply.stderr).toBe(0);

    const written = readTree(out);
    expect(Object.keys(written).sort()).toEqual(Object.keys(before).sort());
    expect(written).toEqual(readTree(applyOut));
    expect(written).not.toEqual(before);
  });
});

// ---------------------------------------------------------------------------
// Row 13: encoding rejections
// ---------------------------------------------------------------------------

describe('row 13: a value that does not fit its encoding is rejected naming the flag', SLOW, () => {
  it.each(
    (
      [
        ['flows', ['add-view', '--id', 'v1', '--type', 'element', '--includes', '{'], 'includes'],
        ['flows', ['update-view', '--id', 'landing', '--links', '{'], 'links'],
        ['flows', ['add-view', '--id', 'v1', '--type', 'element', '--includes', '{"a":1}'], 'includes'],
        ['minimal', ['add-view', '--id', 'v1', '--type', 'element', '--includes', '*, app.api -> app.db'], 'includes'],
        ['flows', ['update-view', '--id', 'landing', '--title', 'x', '--unset-title'], 'title'],
        ['zones', ['update-relationship', '--source', 'shop.web', '--target', 'shop.api', '--technology', 'T', '--match-bidirectional', 'yes'], 'match-bidirectional'],
        ['zones', ['update-relationship', '--source', 'shop.web', '--target', 'shop.api', '--technology', 'T', '--match-bidirectional', 'TRUE'], 'match-bidirectional'],
        ['zones', ['remove-deployment-extend', '--node', 'prod.eu', '--file', 'ext/eu.c4', '--occurrence', 'abc'], 'occurrence'],
      ] as const
    ).flatMap(([model, args, flag]) => [false, true].map((json) => [`${args.join(' ')}${json ? ' --json' : ''}`, model, args, flag, json] as const)),
  )('%s', async (_, model, args, flag, json) => {
    const command = await runCommand(model, json ? [...args, '--json'] : args);
    expect(command.code).toBe(1);
    expect(command.stdout).toBe('');
    expect(command.files).toEqual(modelFiles(model));
    expect(command.stderr).toMatch(new RegExp(`^Error: --${flag}[:.[]`));
  });
});

// ---------------------------------------------------------------------------
// Row 14: the named lossless cases
// ---------------------------------------------------------------------------

describe('row 14: the encoding keeps every value apply accepts', SLOW, () => {
  it('an includes item containing commas stays one item', async () => {
    await expectSameAsApply('minimal', ['add-view', '--id', 'v1', '--type', 'element', '--includes', '["*, app.api -> app.db"]'], {
      op: 'addView', id: 'v1', type: 'element', includes: ['*, app.api -> app.db'],
    });
  });

  it('update-view --unset-title removes the title', async () => {
    const { command } = await expectSameAsApply('flows', ['update-view', '--id', 'landing', '--unset-title'], { op: 'updateView', id: 'landing', title: null });
    expect(command.code).toBe(0);
  });

  it('move-element --unset-parent moves to the model level', async () => {
    const { command } = await expectSameAsApply('spec', ['move-element', '--fqn', 'app.api', '--unset-parent'], { op: 'moveElement', fqn: 'app.api', parent: null });
    expect(command.code).toBe(0);
  });

  it('--match-bidirectional false differs from the flag left out, as in apply', async () => {
    const args = ['update-relationship', '--source', 'a', '--target', 'b', '--technology', 'T'];
    const given = await expectSameAsApply('bidi', [...args, '--match-bidirectional', 'false'], {
      op: 'updateRelationship', source: 'a', target: 'b', technology: 'T', matchBidirectional: false,
    });
    const omitted = await expectSameAsApply('bidi', args, { op: 'updateRelationship', source: 'a', target: 'b', technology: 'T' }, { field: 'source', flag: 'source' });
    expect(given.apply.code).not.toBe(omitted.apply.code);
    expect(given.command.code).not.toBe(omitted.command.code);
  });

  it('--match-bidirectional true selects the bidirectional relationship, as in apply', async () => {
    const args = ['update-relationship', '--source', 'a', '--target', 'b', '--technology', 'T'];
    const mutation = { op: 'updateRelationship', source: 'a', target: 'b', technology: 'T' };
    const chosen = await expectSameAsApply('bidi', [...args, '--match-bidirectional', 'true'], { ...mutation, matchBidirectional: true });
    expect(chosen.command.code).toBe(0);
    const lines = applyLines(chosen.apply.stdout);
    expect(chosen.command.stdout).toBe(lines.length > 0 ? `${lines.join('\n')}\n` : 'updateRelationship: done\n');
    // The other value of the flag picks the other relationship: different files.
    const other = await runApply('bidi', { ...mutation, matchBidirectional: false });
    const trueFiles = (await runApply('bidi', { ...mutation, matchBidirectional: true })).files;
    expect(other.code).toBe(0);
    expect(trueFiles).not.toEqual(other.files);
  });

  it("add-view-step --path '[0]' puts the step before the first top-level statement", async () => {
    const step = { source: 'mailer', target: 'portal.worker', title: 'bounces' };
    const { command } = await expectSameAsApply('flows', ['add-view-step', '--id', 'delivery', '--step', JSON.stringify(step), '--path', '[0]'], {
      op: 'addViewStep', id: 'delivery', step, path: [0],
    });
    expect(command.code).toBe(0);
    // `[i]` is the boundary before top-level statement i (D24); without a path the step would go last.
    const flows = modelFiles('flows')['flows.c4']!;
    const before = "    title 'Delivery'\n    portal.jobs -> portal.worker\n";
    expect(flows.split(before)).toHaveLength(2);
    expect(command.files['flows.c4']).toBe(flows.replace(before, "    title 'Delivery'\n    mailer -> portal.worker 'bounces'\n    portal.jobs -> portal.worker\n"));
  });

  it.each([
    ['null', 'null'],
    ['', ''],
  ])('--title %j is the text %j', async (text, title) => {
    await expectSameAsApply('flows', ['update-view', '--id', 'landing', '--title', text], { op: 'updateView', id: 'landing', title }, { field: 'title', flag: 'title' });
  });
});

// ---------------------------------------------------------------------------
// Row 15: tags (D156)
// ---------------------------------------------------------------------------

describe('row 15: --tags on a generated command (D156)', SLOW, () => {
  it.each([
    ["''", ['--title', 'T', '--tags', ''], { title: 'T' }],
    ["'[]'", ['--tags', '[]'], { tags: [] }],
    ['a JSON array', ['--tags', '["public","internal"]'], { tags: ['public', 'internal'] }],
    ['a comma list', ['--tags', ' public, internal,,edge '], { tags: ['public', 'internal', 'edge'] }],
  ] as const)('%s', async (_, flags, fields) => {
    const { command } = await expectSameAsApply('zones', ['update-view', '--id', 'production', ...flags], { op: 'updateView', id: 'production', ...fields });
    expect(command.code).toBe(0);
  });

  it("'' on a construct that has tags keeps them, as apply without tags", async () => {
    const { command } = await expectSameAsApply('zones', ['update-deployment-node', '--id', 'prod', '--title', 'T', '--tags', ''], {
      op: 'updateDeploymentNode', id: 'prod', title: 'T',
    });
    expect(command.code).toBe(0);
    // `prod` carries #primary in the fixture; the empty list would remove it.
    expect(modelFiles('zones')['deployment.c4']).toContain("environment prod 'Production' {\n    #primary\n");
    expect(command.files['deployment.c4']).toContain('    #primary\n');
  });

  it("'[1]' is the comma list [\"[1]\"] and is rejected at --tags[0]", async () => {
    const { command } = await expectSameAsApply('zones', ['update-view', '--id', 'production', '--tags', '[1]'], { op: 'updateView', id: 'production', tags: ['[1]'] }, {
      field: 'tags',
      flag: 'tags',
    });
    expect(command.code).toBe(1);
    expect(command.stderr.startsWith('Error: --tags[0]: ')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Row 16: a flag given twice
// ---------------------------------------------------------------------------

describe('row 16: a flag given twice takes its second value', SLOW, () => {
  it.each([
    ['string', 'flows', ['update-view', '--id', 'landing', '--title', 'a', '--title', 'b'], { op: 'updateView', id: 'landing', title: 'b' }],
    ['tags', 'zones', ['update-view', '--id', 'production', '--tags', 'public', '--tags', 'internal'], { op: 'updateView', id: 'production', tags: ['internal'] }],
    [
      'value boolean',
      'bidi',
      ['update-relationship', '--source', 'a', '--target', 'b', '--technology', 'T', '--match-bidirectional', 'true', '--match-bidirectional', 'false'],
      { op: 'updateRelationship', source: 'a', target: 'b', technology: 'T', matchBidirectional: false },
    ],
    [
      'number',
      'twice',
      ['remove-deployment-extend', '--node', 'prod', '--file', 'ext.c4', '--occurrence', '1', '--occurrence', '2'],
      { op: 'removeDeploymentExtend', node: 'prod', file: 'ext.c4', occurrence: 2 },
    ],
    [
      'JSON',
      'zones',
      ['update-relationship', '--source', 'shop.web', '--target', 'shop.api', '--style', '{"color":"red"}', '--style', '{"color":"green"}'],
      { op: 'updateRelationship', source: 'shop.web', target: 'shop.api', style: { color: 'green' } },
    ],
  ] as const)('%s', async (_, model, args, mutation) => {
    const { command } = await expectSameAsApply(model, args, mutation);
    expect(command.code).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// lc4m-59 R076: parity of the address-selected and unnamed-creation surfaces
// ---------------------------------------------------------------------------

describe('lc4m-59 R076: SDK, apply and the operation command agree on addressed writes and unnamed creation', SLOW, () => {
  type Files = Record<string, string>;
  /**
   * Runs `body` on a copy of `files` in `<root>/model`, inside one temporary root that also holds any
   * mutations file outside the model directory, and returns its result with the model files after it.
   * The root is removed in every case.
   */
  async function inRoot(files: Files, body: (root: string, model: string) => Promise<Run>): Promise<Run & { files: Files }> {
    const root = mkdtempSync(join(tmpdir(), 'likec4-mutator-view-parity-'));
    try {
      const model = join(root, 'model');
      for (const [name, text] of Object.entries(files)) {
        mkdirSync(join(model, name, '..'), { recursive: true });
        writeFileSync(join(model, name), text, 'utf-8');
      }
      const result = await body(root, model);
      return { ...result, files: readTree(model) };
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
  function commandOn(files: Files, args: readonly string[]): Promise<Run & { files: Files }> {
    const [command, ...flags] = args;
    return inRoot(files, (_root, model) => run([command!, '--dir', model, ...flags]));
  }
  function applyOn(files: Files, mutation: object, project: readonly string[] = []): Promise<Run & { files: Files }> {
    return inRoot(files, (root, model) => {
      const mutations = join(root, 'mutations.json');
      writeFileSync(mutations, JSON.stringify({ mutations: [mutation] }), 'utf-8');
      return run(['apply', '--dir', model, '--mutations', mutations, '--in-place', ...project]);
    });
  }

  const SPEC = 'specification { element system tag core }\n';
  const MODEL = `${SPEC}model {\n  app = system\n  db = system\n}\n`;
  const BASE_BLOCK = 'views {\n  view base {\n    include *\n  }\n}\n';
  const OF_APP = '  view of app {\n    include *\n  }\n';
  const EXTENDS_BASE = '  view extends base {\n    include db\n  }\n';
  /** model.c4 #1 is `view of app`, #2 is `view extends base`, both in the 'Ops' block. */
  const files: Files = {
    'model.c4': `${MODEL}${BASE_BLOCK}views 'Ops' {\n${OF_APP}${EXTENDS_BASE}}\n`,
    // A folder block first: an omitted folder would keep 'Ops' and choose it.
    'other.c4': "views 'Ops' {\n}\nviews {\n}\n",
  };
  const first = { file: 'model.c4', occurrence: 1 };
  const second = { file: 'model.c4', occurrence: 2 };
  const LINKS_VALUE = [{ url: 'https://example.com/docs', label: 'Docs' }];

  it.each([
    {
      name: '(a) update-view --view-address --target',
      args: ['update-view', '--view-address', JSON.stringify(first), '--target', 'db'],
      mutation: { op: 'updateView', id: first, target: 'db' },
      call: (m: LikeC4Mutator) => m.updateView(first, { target: 'db' }),
      result: { changedFiles: ['model.c4'] },
      after: { 'model.c4': files['model.c4']!.replace('view of app', 'view of db') },
      addressLines: [],
    },
    {
      name: '(a) update-view --view-address --unset-extends',
      args: ['update-view', '--view-address', JSON.stringify(second), '--unset-extends'],
      mutation: { op: 'updateView', id: second, extends: null },
      call: (m: LikeC4Mutator) => m.updateView(second, { extends: null }),
      result: { changedFiles: ['model.c4'] },
      after: { 'model.c4': files['model.c4']!.replace('view extends base {', 'view {') },
      addressLines: [],
    },
    {
      name: '(a) move-view --view-address --unset-folder',
      args: ['move-view', '--view-address', JSON.stringify(second), '--file', 'other.c4', '--unset-folder'],
      mutation: { op: 'moveView', id: second, file: 'other.c4', folder: null },
      call: (m: LikeC4Mutator) => m.moveView(second, { file: 'other.c4', folder: null }),
      result: { changedFiles: ['model.c4', 'other.c4'], address: { file: 'other.c4', occurrence: 1 } },
      after: {
        'model.c4': files['model.c4']!.replace(EXTENDS_BASE, ''),
        'other.c4': `views 'Ops' {\n}\nviews {\n${EXTENDS_BASE}}\n`,
      },
      addressLines: ['address: other.c4 #1'],
    },
    {
      name: '(b) add-view --unnamed --tags --links --target',
      args: ['add-view', '--unnamed', '--type', 'element', '--file', 'other.c4', '--folder', 'Ops', '--tags', 'core', '--links', JSON.stringify(LINKS_VALUE), '--target', 'app'],
      mutation: { op: 'addView', id: null, type: 'element', file: 'other.c4', folder: 'Ops', tags: ['core'], links: LINKS_VALUE, target: 'app' },
      call: (m: LikeC4Mutator) => m.addView({ id: null, type: 'element', file: 'other.c4', folder: 'Ops', tags: ['core'], links: LINKS_VALUE, target: 'app' }),
      result: { address: { file: 'other.c4', occurrence: 1 } },
      after: {
        'other.c4': "views 'Ops' {\n  view of app {\n    #core\n    link https://example.com/docs 'Docs'\n    include *\n    autoLayout TopBottom\n  }\n}\nviews {\n}\n",
      },
      addressLines: ['address: other.c4 #1'],
    },
  ])('$name', async ({ args, mutation, call, result, after, addressLines }) => {
    const expected = { ...files, ...(after as Files) };
    const library = LikeC4Mutator.fromFiles(files);
    expect(JSON.parse(JSON.stringify(call(library)))).toStrictEqual(result);
    expect(library.serialize()).toEqual(expected);

    const apply = await applyOn(files, mutation);
    expect([apply.code, apply.stderr]).toEqual([0, '']);
    // The address lines in order, then a single summary line whose wording is not pinned.
    const applyLines = apply.stdout.split('\n');
    expect(applyLines.slice(0, addressLines.length)).toEqual(addressLines);
    expect(applyLines).toHaveLength(addressLines.length + 2);
    expect(applyLines.at(-2)).not.toBe('');
    expect(applyLines.at(-2)!.startsWith('address: ')).toBe(false);
    expect(applyLines.at(-1)).toBe('');
    expect(apply.files).toEqual(expected);

    const text = await commandOn(files, args);
    expect([text.code, text.stderr]).toEqual([0, '']);
    expect(text.stdout).toBe([`${mutation.op}: done`, ...addressLines, ''].join('\n'));
    expect(text.files).toEqual(expected);

    const json = await commandOn(files, [...args, '--json']);
    expect([json.code, json.stderr]).toEqual([0, '']);
    expect(JSON.parse(json.stdout)).toStrictEqual({ operation: mutation.op, result });
    expect(json.files).toEqual(expected);
    await expectValidLikeC4(expected);
  });

  it('(c) an addressed unnamed move that would link a dangling reference is refused on the file field in every transport', async () => {
    // Bound p reads p/a.c4 and p/b.c4; only p/b.c4 imports q's `ghost` (the R079(a) state).
    const configs = { 'p/likec4.config.json': '{"name":"p"}', 'q/likec4.config.json': '{"name":"q"}' };
    const dsl: Files = {
      'p/a.c4': 'specification { element system }\nviews {\n  view {\n    include ghost\n  }\n}\n',
      'p/b.c4': "import ghost from 'q'\nviews {\n}\n",
      'q/q.c4': 'specification { element system }\nmodel {\n  ghost = system\n}\n',
    };
    const all = { ...configs, ...dsl };
    const address = { file: 'p/a.c4', occurrence: 1 };

    const library = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: dsl, configs })).bind('p');
    let error: unknown;
    try {
      library.moveView(address, { file: 'p/b.c4' });
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(InvalidWriteError);
    const refusal = error as InvalidWriteError;
    expect(refusal.field).toBe('file');
    // The only related item: the `ghost` of `include ghost`, p/a.c4 line 4 column 13 (offset 62), read by p.
    expect(refusal.related).toStrictEqual([{
      project: 'p',
      file: 'p/a.c4',
      line: 4,
      column: 13,
      range: { offset: 62, end: 67, line: 3, column: 12 },
      construct: 'project-reference',
    }]);
    expect(library.serialize()).toEqual(dsl);

    const apply = await applyOn(all, { op: 'moveView', id: address, file: 'p/b.c4' }, ['--project', 'p']);
    expect([apply.code, apply.stdout]).toEqual([1, '']);
    expect(apply.stderr).toBe(`Error: mutations[0].file: ${refusal.detail}\n`);
    expect(apply.files).toEqual(all);

    const command = await commandOn(all, ['move-view', '--project', 'p', '--view-address', JSON.stringify(address), '--file', 'p/b.c4']);
    expect([command.code, command.stdout]).toEqual([1, '']);
    expect(command.stderr).toBe(`Error: --file: ${refusal.detail}\n`);
    expect(command.files).toEqual(all);
  });
});

describe('tag commands and apply on a use with text between # and the name (lc4m-71 rows 15, 16)', () => {
  const coordinates = (stderr: string): string[] => stderr.match(/[\w./-]+\.c4:\d+:\d+/g) ?? [];
  const input = (name: string): Record<string, string> => ({
    's.c4': `specification {\n  element s\n  tag ${name}\n}\n`,
    'm.c4': `model {\n  a = s {\n    # /* keep old */ ${name}\n  }\n}\n`,
  });
  const recovered: Record<string, string> = { ...input('old'), 'm.c4': 'model {\n  a = s {\n    ## old\n  }\n}\n' };
  const shared: Record<string, string> = {
    'app/likec4.config.json': '{"name":"app","include":{"paths":["../shared"]}}',
    'app/m.c4': 'specification {\n  element s\n  tag old\n}\nmodel {\n  a = s\n}\n',
    'shared/s.c4': 'views {\n  view v {\n    # /* keep */ old\n    include *\n  }\n}\n',
  };
  const rename = {
    write: { command: 'rename-tag', flags: ['--name', 'old', '--new-name', 'fresh'] },
    mutation: { op: 'renameTag', name: 'old', newName: 'fresh' },
  };
  const removal = { write: { command: 'remove-tag', flags: ['--name', 'old'] }, mutation: { op: 'removeTag', name: 'old' } };

  it('renames the use and keeps the text before its name', async () => {
    for (const write of [rename.write, { mutations: [rename.mutation] }]) {
      const result = await runDeploymentWrite(input('old'), write);
      expect([result.code, result.stderr, result.files]).toEqual([0, '', input('fresh')]);
    }
  });

  it.each([
    ['remove-tag on --name, at the #', input('old'), removal, '--name', 'name', ['m.c4:3:5'], []],
    ['rename-tag on --new-name for a shared file', shared, rename, '--new-name', 'newName', undefined, ['--project', 'app']],
    ['rename-tag on --new-name for a file with a syntax error', recovered, rename, '--new-name', 'newName', undefined, []],
    ['remove-tag on --name for a recovered use, at the second #', recovered, removal, '--name', 'name', ['m.c4:3:6'], []],
  ] as Array<[string, Record<string, string>, typeof rename | typeof removal, string, string, string[] | undefined, string[]]>)(
    'refuses %s', async (_label, files, operation, flag, field, places, options) => {
      const command = await runDeploymentWrite(files, { ...operation.write, output: 'existing' }, options);
      const batch = await runDeploymentWrite(files, { mutations: [operation.mutation], output: 'existing' }, options);
      expect(command.stderr).toContain(`${flag}:`);
      expect(batch.stderr).toContain(`mutations[0].${field}:`);
      for (const result of [command, batch]) {
        expect([result.code, result.stdout, result.files, result.output]).toEqual([1, '', files, { 'sentinel.txt': 'keep' }]);
        if (places) expect(coordinates(result.stderr)).toEqual(places);
      }
    });

  it('a removal after a rename in one batch sees the renamed use, and nothing is published', async () => {
    const files = input('old');
    const result = await runDeploymentWrite(files, {
      mutations: [{ op: 'renameTag', name: 'old', newName: 'new' }, { op: 'removeTag', name: 'new' }], output: 'new',
    });
    expect([result.code, result.stdout, result.files, result.output]).toEqual([1, '', files, undefined]);
    expect(result.stderr).toContain('mutations[1].name:');
    expect(coordinates(result.stderr)).toEqual(['m.c4:3:5']);
  });
});
