/**
 * The read commands (rows 27–31 of the lc4m-15.31 test matrix): each read
 * mode prints with `--json` the value of the library method it maps to for
 * the same arguments (US-3, SC-008, D138, INV-6 exception 3), a missing
 * `get-*` construct exits 1 while an absent specification and empty lists
 * succeed (D148), an unnamed view is listed with its address (lc4m-59), the new
 * commands print readable text naming what they read, and `list-elements`
 * keeps its text (INV-6).  `list-views-blocks` and `get-globals` join
 * them (lc4m-15.32.1 rows 9, 11).
 *
 * The program runs in process through `buildProgram`.  Expected sides are
 * the library methods' own values for the same arguments, and for row 31
 * the text `list-elements` printed before this change.
 */
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildProgram } from '../../src/cli/program.js';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { loadDirectory } from '../../src/cli/files.js';
import { LikeC4Workspace, type SpecificationInfo } from '../../src/index.js';
import { expectValidLikeC4 } from '../helpers/likec4-model.js';

const SLOW = { timeout: 300_000 };
const FIXTURES = resolve(import.meta.dirname, '..', 'fixtures');

/**
 * The views-flows fixture (elements, relationships, a specification, views
 * of the three types in two files, deployment) and one more deployment
 * relationship, of kind `call` and in the other direction, so that every
 * deployment relationship filter narrows the list.
 */
function richModel(): string {
  const dir = mkdtempSync(join(tmpdir(), 'likec4-mutator-read-'));
  cpSync(join(FIXTURES, 'views-flows'), dir, { recursive: true });
  writeFileSync(join(dir, 'replies.c4'), "deployment {\n  main.back -[call]-> main.front 'replies'\n}\n", 'utf-8');
  return dir;
}

/** A directory holding `files`. */
function modelOf(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'likec4-mutator-read-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text, 'utf-8');
  return dir;
}

const RICH = richModel();
const MINIMAL = join(FIXTURES, 'minimal');
/** A model with no specification and none of the constructs the lists read. */
const EMPTY = modelOf({ 'model.c4': 'model {\n}\n' });

describe('Structured specification summary through the CLI', SLOW, () => {
  it('returns color-only declarations with their original literal and source span', async () => {
    const text = 'specification {\n  color first rgba(34, 68, 102, 50%)\n}\n';
    const files = { 'palette.c4': text };
    await expectValidLikeC4(files);
    const result = await read(modelOf(files), ['get-specification', '--json']);
    expect([result.code, result.stderr]).toEqual([0, '']);
    const data = JSON.parse(result.stdout) as SpecificationInfo;
    expect(data).toMatchObject({ elementKinds: [], relationshipKinds: [], tags: [], elementKindDetails: [], relationshipKindDetails: [], deploymentNodeKindDetails: [], tagDetails: [] });
    expect(data.colors).toEqual([{
      name: 'first', value: 'rgba(34, 68, 102, 50%)', file: 'palette.c4', sourceRange: {
        line: 1, column: 2, offset: 'specification {\n  '.length, end: text.lastIndexOf('\n}'),
      },
    }]);
  });

  it('keeps all five ordered detail arrays and supports the legacy text summary', async () => {
    const files = {
      'a.c4': `specification {
  element zebra { notation 'Profile' style { sizing fixed } }
  relationship sends { multiple false }
  deploymentNode mainVm { style { sizing auto } }
  tag primary { color ink }
  color ink #112233
}
`,
      'z.c4': `specification {
  element api
  relationship reads
  deploymentNode backupVm
  tag secondary
  color paper rgb(11, 22, 33)
}
`,
    };
    await expectValidLikeC4(files);
    const dir = modelOf(files);
    const result = await read(dir, ['get-specification', '--json']);
    expect([result.code, result.stderr]).toEqual([0, '']);
    const data = JSON.parse(result.stdout) as SpecificationInfo;
    expect(data).toMatchObject({ elementKinds: ['zebra', 'api'], relationshipKinds: ['sends', 'reads'], deploymentNodeKinds: ['mainVm', 'backupVm'], tags: ['primary', 'secondary'] });
    expect(data.elementKindDetails).toMatchObject([{ kind: 'zebra', notation: 'Profile', style: { sizing: 'fixed' } }, { kind: 'api' }]);
    expect(data.relationshipKindDetails).toMatchObject([{ kind: 'sends', multiple: false }, { kind: 'reads' }]);
    expect(data.deploymentNodeKindDetails).toMatchObject([{ kind: 'mainVm', style: { sizing: 'auto' } }, { kind: 'backupVm' }]);
    expect(data.tagDetails).toMatchObject([{ name: 'primary', color: 'ink' }, { name: 'secondary' }]);
    expect(data.colors).toMatchObject([{ name: 'ink', value: '#112233' }, { name: 'paper', value: 'rgb(11, 22, 33)' }]);
    const spans: Array<[Array<{ file?: string; sourceRange: { offset: number; end: number; line: number; column: number } }>, number, [string, string]]> = [
      [data.elementKindDetails, 1, ["element zebra { notation 'Profile' style { sizing fixed } }", 'element api']],
      [data.relationshipKindDetails, 2, ['relationship sends { multiple false }', 'relationship reads']],
      [data.deploymentNodeKindDetails, 3, ['deploymentNode mainVm { style { sizing auto } }', 'deploymentNode backupVm']],
      [data.tagDetails, 4, ['tag primary { color ink }', 'tag secondary']],
      [data.colors, 5, ['color ink #112233', 'color paper rgb(11, 22, 33)']],
    ];
    for (const [values, line, expected] of spans) {
      expect(values.map((value) => value.file)).toEqual(['a.c4', 'z.c4']);
      for (const [index, { file, sourceRange }] of values.entries()) {
        expect(sourceRange).toMatchObject({ line, column: 2 });
        expect(files[file as keyof typeof files].slice(sourceRange.offset, sourceRange.end)).toBe(expected[index]);
      }
    }
    const text = await read(dir, ['get-specification']);
    expect([text.code, text.stderr]).toEqual([0, '']);
    for (const names of ['zebra, api', 'sends, reads', 'mainVm, backupVm', 'primary, secondary']) expect(text.stdout).toContain(names);
  });
});

interface Run {
  code: number;
  stdout: string;
  stderr: string;
}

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

/** A read command on `dir` (`--dir` added). */
function read(dir: string, args: readonly string[]): Promise<Run> {
  const [command, ...flags] = args;
  return run([command, '--dir', dir, ...flags]);
}

async function mutatorOf(dir: string): Promise<LikeC4Mutator> {
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'fixture', files: loadDirectory(dir) });
  return workspace.bind('default');
}

/** The value as JSON reads it back. */
function asJson(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value)) as unknown;
}

it('list-views and get-view JSON/text contracts for a written dynamic flow', async () => {
  const files = { 'm.c4': `specification { element system }
model { a = system b = system }
views {
  dynamic view d {
    alt {
      when 'Accepted' { a -> b 'Request' }
    }
  }
}
` };
  const dir = modelOf(files);
  const list = ['list-views', '--type', 'dynamic'];
  const get = ['get-view', '--id', 'd'];
  const [listing, detail, listText, getText] = await Promise.all([
    read(dir, [...list, '--json']), read(dir, [...get, '--json']), read(dir, list), read(dir, get),
  ]);
  for (const result of [listing, detail, listText, getText]) expect([result.code, result.stderr]).toEqual([0, '']);

  const listed = JSON.parse(listing.stdout);
  const shown = JSON.parse(detail.stdout);
  expect(listed).toEqual([shown]);
  expect(shown).toEqual(asJson((await mutatorOf(dir)).getView('d')));
  expect(shown.steps).toMatchObject([{
    type: 'opaque', keyword: 'alt',
    flow: { inModel: true, parts: [{
      keyword: 'when', path: [0, 0], title: 'Accepted', inModel: true,
      statements: [{
        type: 'step', path: [0, 0, 0], inModel: true,
        step: { source: { text: 'a', target: 'a' }, target: { text: 'b', target: 'b' }, arrow: '->', title: 'Request', inModel: true },
      }],
    }] },
  }]);
  expect(listText.stdout).toBe('d  [dynamic]  (m.c4)\n');
  expect(getText.stdout).toBe('ID:    d\nType:  dynamic\nFile:  m.c4:4\nRules: 0\nSteps: 1\n');
});

it('C03 config-free get-element applies native defaults to both default selections', async () => {
  const files = {
    'model.c4': `specification { element service }
model { store = service 'Storage' { icon tech:postgresql } }`,
  };
  const dir = modelOf(files);
  const flat = LikeC4Mutator.fromFiles(files).getElement('store');
  expect(flat).toMatchObject({ fqn: 'store', title: 'Storage' });
  expect(flat?.style).toEqual({ icon: 'tech:postgresql' });
  expect(flat?.technology).toBeUndefined();

  for (const selector of [[], ['--project', 'default']]) {
    const args = ['get-element', '--fqn', 'store', ...selector];
    const json = await read(dir, [...args, '--json']);
    const text = await read(dir, args);
    expect([json.code, json.stderr, text.code, text.stderr]).toEqual([0, '', 0, '']);
    expect(JSON.parse(json.stdout)).toMatchObject({
      fqn: 'store', title: 'Storage', technology: 'Postgresql',
      style: { shape: 'rectangle', color: 'primary', size: 'md', icon: 'tech:postgresql' },
      ownStyle: { icon: 'tech:postgresql' },
    });
    expect(text.stdout).toMatch(/^Technology:\s+Postgresql$/m);
  }
});

it.each([
  { command: 'list-views', nested: { id: 'nestedOverview' }, literal: { id: 'literalOverview' } },
  { command: 'list-views-blocks', nested: { views: ['nestedOverview'] }, literal: { views: ['literalOverview'] } },
  { command: 'list-library-icon-uses', nested: { name: 'tech:react' }, literal: { name: 'tech:vue' } },
])('C03 $command filters nested sources using the host separator', async ({ command, nested, literal }) => {
  const dir = modelOf({ 'other.c4': `specification { element service }
model { other = service { icon tech:postgresql } }
views { view otherOverview { include * } }` });
  const source = 'architecture/diagrams/model.c4';
  const absolute = join(dir, source);
  const filter = async (file: string) => {
    const result = await read(dir, [command, '--file', file, '--json']);
    expect([result.code, result.stderr]).toEqual([0, '']);
    return JSON.parse(result.stdout);
  };
  try {
    mkdirSync(dirname(absolute), { recursive: true });
    writeFileSync(absolute, `model { nested = service { icon tech:react } }
views { view nestedOverview { include * } }`);
    for (const file of new Set([source, join('architecture', 'diagrams', 'model.c4')])) {
      expect(await filter(file)).toMatchObject([{ file: source, ...nested }]);
    }
    expect(await filter(`./${source}`)).toEqual([]);
    if (sep === '/') {
      const literalFile = 'legacy\\model.c4';
      writeFileSync(join(dir, literalFile), `model { literal = service { icon tech:vue } }
views { view literalOverview { include * } }`);
      expect(await filter(source.replaceAll('/', '\\'))).toEqual([]);
      expect(await filter(literalFile)).toMatchObject([{ file: literalFile, ...literal }]);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Row 27: every read mode and parameter equals its library method
// ---------------------------------------------------------------------------

interface ReadCase {
  args: string[];
  call: (m: LikeC4Mutator) => unknown;
  /** For a filter: the same method without it, whose value must differ */
  unfiltered?: (m: LikeC4Mutator) => unknown;
}

const READS: ReadCase[] = [
  { args: ['list-elements'], call: (m) => m.listElements() },
  { args: ['list-elements', '--kind', 'ui'], call: (m) => m.listElements({ kind: 'ui' }), unfiltered: (m) => m.listElements() },
  { args: ['list-elements', '--parent', 'portal'], call: (m) => m.listElements({ parentFqn: 'portal' }), unfiltered: (m) => m.listElements() },
  { args: ['get-element', '--fqn', 'portal.web'], call: (m) => m.getElement('portal.web') },
  { args: ['get-element', '--fqn', 'portal.gateway', '--source'], call: (m) => m.getElementSource('portal.gateway') },
  { args: ['get-relationships'], call: (m) => m.getRelationships() },
  {
    args: ['get-relationships', '--source-fqn', 'portal.worker'],
    call: (m) => m.getRelationships({ sourceFqn: 'portal.worker' }),
    unfiltered: (m) => m.getRelationships(),
  },
  {
    args: ['get-relationships', '--target-fqn', 'portal.gateway'],
    call: (m) => m.getRelationships({ targetFqn: 'portal.gateway' }),
    unfiltered: (m) => m.getRelationships(),
  },
  { args: ['get-specification'], call: (m) => m.getSpecification() },
  { args: ['list-views'], call: (m) => m.listViews() },
  { args: ['list-views', '--type', 'dynamic'], call: (m) => m.listViews({ type: 'dynamic' }), unfiltered: (m) => m.listViews() },
  { args: ['list-views', '--file', 'platform.c4'], call: (m) => m.listViews({ file: 'platform.c4' }), unfiltered: (m) => m.listViews() },
  { args: ['get-view', '--id', 'landing'], call: (m) => m.getView('landing') },
  { args: ['list-views-blocks'], call: (m) => m.listViewsBlocks() },
  {
    args: ['list-views-blocks', '--file', 'platform.c4'],
    call: (m) => m.listViewsBlocks({ file: 'platform.c4' }),
    unfiltered: (m) => m.listViewsBlocks(),
  },
  { args: ['get-globals'], call: (m) => m.getGlobals() },
  { args: ['list-deployment-nodes'], call: (m) => m.listDeploymentNodes() },
  { args: ['list-deployment-nodes', '--kind', 'pod'], call: (m) => m.listDeploymentNodes({ kind: 'pod' }), unfiltered: (m) => m.listDeploymentNodes() },
  {
    args: ['list-deployment-nodes', '--parent-id', 'main'],
    call: (m) => m.listDeploymentNodes({ parentId: 'main' }),
    unfiltered: (m) => m.listDeploymentNodes(),
  },
  { args: ['get-deployment-node', '--id', 'main.front'], call: (m) => m.getDeploymentNode('main.front') },
  { args: ['get-deployment-node-kind', '--kind', 'pod'], call: (m) => m.getDeploymentNodeKind('pod') },
  { args: ['list-deployment-instances'], call: (m) => m.listDeploymentInstances() },
  {
    args: ['list-deployment-instances', '--node-id', 'main.back'],
    call: (m) => m.listDeploymentInstances({ nodeId: 'main.back' }),
    unfiltered: (m) => m.listDeploymentInstances(),
  },
  {
    args: ['list-deployment-instances', '--element', 'portal.web'],
    call: (m) => m.listDeploymentInstances({ element: 'portal.web' }),
    unfiltered: (m) => m.listDeploymentInstances(),
  },
  { args: ['get-deployment-instance', '--id', 'main.front.gateway'], call: (m) => m.getDeploymentInstance('main.front.gateway') },
  { args: ['list-deployment-relationships'], call: (m) => m.listDeploymentRelationships() },
  {
    args: ['list-deployment-relationships', '--source', 'main.front'],
    call: (m) => m.listDeploymentRelationships({ source: 'main.front' }),
    unfiltered: (m) => m.listDeploymentRelationships(),
  },
  {
    args: ['list-deployment-relationships', '--target', 'main.front'],
    call: (m) => m.listDeploymentRelationships({ target: 'main.front' }),
    unfiltered: (m) => m.listDeploymentRelationships(),
  },
  {
    args: ['list-deployment-relationships', '--kind', 'call'],
    call: (m) => m.listDeploymentRelationships({ kind: 'call' }),
    unfiltered: (m) => m.listDeploymentRelationships(),
  },
];

describe('row 27: with --json each read mode prints the value of its library method', SLOW, () => {
  it.each(READS.map((c) => [c.args.join(' '), c] as const))('%s', async (_, c) => {
    const result = await read(RICH, [...c.args, '--json']);
    expect(result.stderr).toBe('');
    expect(result.code).toBe(0);
    const mutator = await mutatorOf(RICH);
    const value = c.call(mutator);
    expect(value).not.toBeNull();
    if (c.unfiltered) expect(asJson(value)).not.toEqual(asJson(c.unfiltered(mutator)));
    expect(JSON.parse(result.stdout)).toStrictEqual(asJson(value));
  });

  it('prints the exact mixed-EOL element slice from signed source with a final output LF', async () => {
    const files = { 'model.c4': "\uFEFFspecification { element service }\r\nmodel {\r\n  api = service 'API' {\r\n    technology 'TypeScript'\n  }\r\n}" };
    const slice = "api = service 'API' {\r\n    technology 'TypeScript'\n  }";
    expect(LikeC4Mutator.fromFiles(files).getElementSource('api')).toBe(slice);
    const dir = modelOf(files);
    try {
      const args = ['get-element', '--fqn', 'api', '--source'];
      expect(await read(dir, args)).toEqual({ code: 0, stderr: '', stdout: slice + '\n' });
      expect(await read(dir, [...args, '--json'])).toEqual({
        code: 0, stderr: '', stdout: "\"api = service 'API' {\\r\\n    technology 'TypeScript'\\n  }\"\n",
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

// ---------------------------------------------------------------------------
// Row 28: exit codes
// ---------------------------------------------------------------------------

describe('row 28: a missing get-* exits 1; no specification and empty lists succeed', SLOW, () => {
  it.each(
    [
      ['get-element', '--fqn', 'does.not.exist'],
      ['get-view', '--id', 'nope'],
      ['get-deployment-node', '--id', 'nope'],
      ['get-deployment-instance', '--id', 'nope'],
      ['get-deployment-node-kind', '--kind', 'nope'],
    ].flatMap((args) => [false, true].map((json) => [`${args.join(' ')}${json ? ' --json' : ''}`, json ? [...args, '--json'] : args] as const)),
  )('%s', async (_, args) => {
    const result = await read(RICH, args);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).not.toBe('');
  });

  it('get-globals of a model without globals succeeds; --json prints four empty lists', async () => {
    const empty = { predicateGroups: [], dynamicPredicateGroups: [], styles: [], styleGroups: [] };
    expect((await mutatorOf(EMPTY)).getGlobals()).toEqual(empty);
    const text = await read(EMPTY, ['get-globals']);
    expect(text.code).toBe(0);
    expect(text.stderr).toBe('');
    const json = await read(EMPTY, ['get-globals', '--json']);
    expect(json.code).toBe(0);
    expect(JSON.parse(json.stdout)).toEqual(empty);
  });

  it('get-specification of a model without one succeeds; --json prints null', async () => {
    expect((await mutatorOf(EMPTY)).getSpecification()).toBeNull();
    const text = await read(EMPTY, ['get-specification']);
    expect(text.code).toBe(0);
    expect(text.stderr).toBe('');
    // Readable text says so (US-3); its wording is not a contract.
    expect(text.stdout.trim()).not.toBe('');
    const json = await read(EMPTY, ['get-specification', '--json']);
    expect(json.code).toBe(0);
    expect(JSON.parse(json.stdout)).toBeNull();
  });

  it.each([
    'list-elements',
    'get-relationships',
    'list-views',
    'list-views-blocks',
    'list-deployment-nodes',
    'list-deployment-instances',
    'list-deployment-relationships',
  ])(
    '%s of a model with none succeeds; --json prints []',
    async (command) => {
      const text = await read(EMPTY, [command]);
      expect(text.code).toBe(0);
      expect(text.stderr).toBe('');
      const json = await read(EMPTY, [command, '--json']);
      expect(json.code).toBe(0);
      expect(JSON.parse(json.stdout)).toEqual([]);
    },
  );
});

// ---------------------------------------------------------------------------
// Row 29: an unnamed view
// ---------------------------------------------------------------------------

describe('row 29: an unnamed view is listed with its address; the native id is not addressable', SLOW, () => {
  it('list-views holds it; get-view with the id it reports exits 1, with its address prints it', async () => {
    const mutator = await mutatorOf(RICH);
    const views = mutator.listViews();
    const unnamed = views.filter((v) => v.id === null);
    expect(unnamed).toHaveLength(1);
    const list = await read(RICH, ['list-views', '--json']);
    expect(list.code).toBe(0);
    expect(JSON.parse(list.stdout)).toStrictEqual(asJson(views));
    // The reported id is null; a flag carries it as the text "null".
    const id = String(unnamed[0].id);
    expect(mutator.getView(id)).toBeNull();
    const get = await read(RICH, ['get-view', '--id', id]);
    expect(get.code).toBe(1);
    expect(get.stdout).toBe('');
    // lc4m-59 US-2: the address it is listed with selects it.
    const address = unnamed[0].address;
    expect(address).toBeDefined();
    const byAddress = await read(RICH, ['get-view', '--view-address', JSON.stringify(address), '--json']);
    expect([byAddress.code, byAddress.stderr]).toEqual([0, '']);
    expect(JSON.parse(byAddress.stdout)).toStrictEqual(asJson(unnamed[0]));
  });
});

// ---------------------------------------------------------------------------
// Row 30: readable text of the new read commands
// ---------------------------------------------------------------------------

describe('row 30: the new read commands print readable text naming what they read', SLOW, () => {
  const ids = (items: Array<{ id: string | null }>): string[] => items.flatMap((i) => (i.id === null ? [] : [i.id]));
  it.each([
    {
      args: ['get-relationships'],
      names: (m: LikeC4Mutator) => m.getRelationships().flatMap((r) => [r.sourceFqn, r.targetFqn]),
    },
    {
      args: ['get-specification'],
      names: (m: LikeC4Mutator) => {
        const spec = m.getSpecification()!;
        return [...spec.elementKinds, ...spec.relationshipKinds, ...(spec.deploymentNodeKinds ?? []), ...spec.tags];
      },
    },
    { args: ['list-views'], names: (m: LikeC4Mutator) => ids(m.listViews()) },
    { args: ['get-view', '--id', 'landing'], names: (m: LikeC4Mutator) => [m.getView('landing')!.id!] },
    {
      args: ['get-globals'],
      names: (m: LikeC4Mutator) => {
        const g = m.getGlobals();
        return [...g.predicateGroups, ...g.dynamicPredicateGroups, ...g.styles, ...g.styleGroups].map((d) => d.name);
      },
    },
    {
      args: ['list-views-blocks'],
      names: (m: LikeC4Mutator) => m.listViewsBlocks().flatMap((b) => [b.file, ...b.views.flatMap((v) => (v === null ? [] : [v]))]),
    },
    { args: ['list-deployment-nodes'], names: (m: LikeC4Mutator) => ids(m.listDeploymentNodes()) },
    { args: ['get-deployment-node', '--id', 'main.front'], names: (m: LikeC4Mutator) => [m.getDeploymentNode('main.front')!.id] },
    { args: ['get-deployment-node-kind', '--kind', 'pod'], names: (m: LikeC4Mutator) => [m.getDeploymentNodeKind('pod')!.kind] },
    { args: ['list-deployment-instances'], names: (m: LikeC4Mutator) => ids(m.listDeploymentInstances()) },
    {
      args: ['get-deployment-instance', '--id', 'main.front.gateway'],
      names: (m: LikeC4Mutator) => [m.getDeploymentInstance('main.front.gateway')!.id],
    },
    {
      args: ['list-deployment-relationships'],
      names: (m: LikeC4Mutator) => m.listDeploymentRelationships().flatMap((r) => [r.source.id, r.target.id]),
    },
  ])('$args.0', async ({ args, names }) => {
    const expected = names(await mutatorOf(RICH));
    expect(expected.length).toBeGreaterThan(0);
    const result = await read(RICH, args);
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout).not.toBe('');
    for (const name of expected) expect(result.stdout).toContain(name);
  });
});

// ---------------------------------------------------------------------------
// Row 31: the kept text of list-elements
// ---------------------------------------------------------------------------

describe('row 31: list-elements keeps its text', SLOW, () => {
  it('lists the elements of the minimal fixture', async () => {
    const result = await read(MINIMAL, ['list-elements']);
    expect(result.code).toBe(0);
    expect(result.stdout.split('\n')).toEqual([
      'app  [system]  "My Application"',
      'app.api  [service]  "REST API"  (TypeScript / Express)',
      'app.db  [database]  "PostgreSQL"  (PostgreSQL 16)',
      '',
    ]);
  });

  it('prints No elements found when the filter matches none', async () => {
    const result = await read(MINIMAL, ['list-elements', '--kind', 'nothing']);
    expect(result.code).toBe(0);
    expect(result.stdout).toBe('No elements found\n');
  });
});

// ---------------------------------------------------------------------------
// Items the parser recovers without an operand (lc4m-61, row 12)
// ---------------------------------------------------------------------------

describe('the read commands on items recovered without an operand (lc4m-61 row 12)', SLOW, () => {
  const files = {
    'm.c4': `specification {
  element system
  tag a
}
model {
  s = system
}
global {
  predicateGroup pg {
    include * where (not) and tag is #a
  }
}
views {
  view v {
    include *
    include ->
  }
}
`,
  };
  let dir: string;
  beforeAll(() => {
    dir = modelOf(files);
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it.each([
    { args: ['get-view', '--id', 'v'], text: 'ID:    v\nType:  element\nFile:  m.c4:14\nRules: 2\n', call: (m: LikeC4Mutator) => m.getView('v') as unknown },
    { args: ['list-views'], text: 'v  [element]  (m.c4)\n', call: (m: LikeC4Mutator) => m.listViews() as unknown },
    { args: ['get-globals'], text: 'predicateGroup  pg  (m.c4:9)\n', call: (m: LikeC4Mutator) => m.getGlobals() as unknown },
  ])('$args.0 prints its summary, and the library value with --json', async ({ args, text, call }) => {
    const summary = await read(dir, args);
    expect(summary).toEqual({ code: 0, stdout: text, stderr: '' });

    const json = await read(dir, [...args, '--json']);
    expect([json.code, json.stderr]).toEqual([0, '']);
    const value = JSON.parse(json.stdout);
    expect(value).toEqual(asJson(call(await mutatorOf(dir))));
    if (args[0] === 'get-globals') {
      expect(value.predicateGroups[0].predicates[0].items).toMatchObject([
        { text: '* where (not) and tag is #a', expression: { type: 'wildcard' }, where: { and: [{ field: 'tag', operator: 'is', value: 'a' }] } },
      ]);
    } else {
      const view = args[0] === 'get-view' ? value : value[0];
      expect(view.rules[1].items).toMatchObject([
        { text: '->', expression: { type: 'incoming', target: { type: 'element', ref: { text: '', target: null } } } },
      ]);
    }
  });

  it('get-view still refuses a malformed address and an unknown view', async () => {
    const malformed = await read(dir, ['get-view', '--view-address', '{"file":"m.c4","occurrence":0}']);
    expect([malformed.code, malformed.stdout]).toEqual([1, '']);
    expect(malformed.stderr.startsWith('Error: --view-address.occurrence: '), malformed.stderr).toBe(true);
    const unknown = await read(dir, ['get-view', '--id', 'nope']);
    expect([unknown.code, unknown.stdout]).toEqual([1, '']);
    expect(unknown.stderr).not.toBe('');
  });
});
