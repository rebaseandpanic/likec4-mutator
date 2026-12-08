/**
 * The reference catalogue (`buildReferenceCatalogue`) against LikeC4's own
 * linker (rows 2–4 of lc4m-15.30): every FR-001 role is present, the
 * catalogue equals `linkedCatalogueReferences` one to one on
 * (file, offset, role, text, target, unmodelled), resolved and unresolved,
 * and text the parser could not recover stays outside both.  The place
 * resolver (`resolveAt`) links a text written at an entry's place as LikeC4
 * links it there (row 77).  References to global definitions (`global
 * predicate` / `global style`, role `global-reference`) are catalogued with
 * the definition LikeC4's linker binds them to (lc4m-15.32.1 row 12).
 *
 * FX are the reference fixtures `refs-catalog`, `refs-flows` and
 * `refs-import` (D116, D118); each gets an unresolved copy in which a few
 * declarations are renamed, so references into them stop resolving.  The
 * expected side is LikeC4 only: the linked AST walked by the oracle, its
 * lexer and parse tree for the unrecovered tokens.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { createLanguageServices, NoFileSystem, NoLikeC4ManualLayouts } from '@likec4/language-server/module';
import { compareNaturalHierarchically } from '@likec4/core/utils';
import { CstUtils } from 'langium';
import { describe, expect, it } from 'vitest';
import { C4Parser } from '../../src/parser/parser.js';
import { DeploymentIndex } from '../../src/query/deployment-index.js';
import { buildReferenceCatalogue, type CatalogueEntry, type ReferenceCatalogue } from '../../src/query/reference-catalogue.js';
import { ViewIndex } from '../../src/query/view-index.js';
import { WorkspaceIndex } from '../../src/query/workspace-index.js';
import {
  expectValidLikeC4,
  linkedCatalogueReferences,
  linkedKindReferences,
  linkedReferences,
  linkedViewReferences,
  validateLikeC4,
  type LinkedCatalogueReference,
} from '../helpers/likec4-model.js';

/** The FR-001 role enum of lc4m-15.30 (`unrecovered` is not a catalogue role, D113). */
const ROLES = [
  'relationship-endpoint',
  'extend-element-target',
  'extend-relationship-endpoint',
  'deployment-relationship-endpoint',
  'extend-node-target',
  'instance-of',
  'view-of',
  'view-extends',
  'predicate-item',
  'navigate-to',
  'step-endpoint',
  'style-target',
  'rank-target',
  'global-or-import',
  'global-reference',
] as const;

/** A workspace: its files in load order, and the folders LikeC4 registers as projects. */
interface Workspace {
  name: string;
  files: Record<string, string>;
  projects?: readonly string[];
}

/** The files of a fixture, keyed by `/`-separated path, loaded in byte order of the paths. */
function readFixture(name: string): Record<string, string> {
  const root = join(import.meta.dirname, '..', 'fixtures', name);
  const paths: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) walk(path);
      else paths.push(relative(root, path).split(sep).join('/'));
    }
  };
  walk(root);
  return Object.fromEntries(paths.sort().map((path) => [path, readFileSync(join(root, ...path.split('/')), 'utf8')]));
}

/** `files` with `from` replaced by `to` in `file`; `from` must occur there exactly once. */
function edited(files: Record<string, string>, file: string, from: string, to: string): Record<string, string> {
  const source = files[file];
  expect(source?.split(from).length, `'${from}' once in ${file}`).toBe(2);
  return { ...files, [file]: source!.replace(from, to) };
}

const FX: Workspace[] = [
  { name: 'refs-catalog', files: readFixture('refs-catalog') },
  { name: 'refs-flows', files: readFixture('refs-flows') },
  { name: 'refs-import', files: readFixture('refs-import'), projects: ['main', 'other'] },
];
const [CATALOG, FLOWS, IMPORT] = FX as [Workspace, Workspace, Workspace];

/** Copies of FX in which an element, a deployment node or a view and the references into them stop resolving. */
const UNRESOLVED: Workspace[] = [
  {
    name: 'refs-catalog, unresolved',
    files: [
      ['model9.c4', "api = service 'API' {", "apiGone = service 'API' {"],
      ['views.c4', 'view shopView of shop', 'view shopGone of shop'],
      ['deployment.c4', 'host secondary', 'host gone'],
    ].reduce((files, [file, from, to]) => edited(files, file!, from!, to!), CATALOG.files),
  },
  {
    name: 'refs-flows, unresolved',
    files: [
      ['model.c4', "worker = component 'Worker'", "workerGone = component 'Worker'"],
      ['views2.c4', 'dynamic view checkout', 'dynamic view checkoutGone'],
      ['deployment.c4', 'pod back', 'pod gone'],
    ].reduce((files, [file, from, to]) => edited(files, file!, from!, to!), FLOWS.files),
  },
  {
    name: 'refs-import, unresolved',
    files: edited(IMPORT.files, 'other/model.c4', "peer = unit 'Peer'", "peerGone = unit 'Peer'"),
    projects: IMPORT.projects,
  },
];

const oracle = (workspace: Workspace): Promise<LinkedCatalogueReference[]> =>
  linkedCatalogueReferences(workspace.files, { ...(workspace.projects && { projects: workspace.projects }), globalReferences: true });

/** The library's catalogue of `files`, parsed standalone. */
function standaloneCatalogue(files: Record<string, string>): ReferenceCatalogue {
  const documents = Object.entries(files).map(([file, source]) => ({ file, ast: new C4Parser().parse(source).ast }));
  return buildReferenceCatalogue(new WorkspaceIndex(documents), new DeploymentIndex(documents), new ViewIndex(documents));
}

function catalogue(files: Record<string, string>): readonly CatalogueEntry[] {
  return standaloneCatalogue(files).entries();
}

describe('physical evidence for authored deployment endpoints', () => {
  const file = 'deployment.c4';
  const source = 'specification { element service deploymentNode zone }\n'
    + 'model { app = service { leaf = service } }\n'
    + 'deployment {\n  zone prod {\n    zone eu {\n      replica = instanceOf app\n'
    + '      replica.leaf -> sink\n      replica.missing -> sink\n    }\n  }\n  zone sink\n}\n';
  const extra = 'extra.c4';
  const extension = 'deployment { extend prod.eu { replica = instanceOf app } }\n';
  const at = (path: string, contents: string, spelling: string, prefix = '', suffix = '') => {
    const offset = contents.indexOf(prefix + spelling + suffix) + prefix.length;
    expect(offset).toBeGreaterThanOrEqual(prefix.length);
    const preceding = contents.slice(0, offset).split('\n');
    return { file: path, range: { offset, end: offset + spelling.length, line: preceding.length - 1, column: preceding.at(-1)!.length } };
  };
  const prod = at(file, source, 'prod', 'zone ');
  const eu = at(file, source, 'eu', 'zone ');
  const replica = at(file, source, 'replica', '', ' = instanceOf');
  const instanceOf = at(file, source, 'app', 'instanceOf ');
  const app = at(file, source, 'app', '', ' = service');
  const leaf = at(file, source, 'leaf', '', ' = service');
  const lexical = { deployment: 'prod.eu.replica', element: 'app.leaf' };

  it('distinguishes the short authored route from the complete canonical deployment path', async () => {
    const files = { [file]: source };
    const oracle = await linkedCatalogueReferences(files, { declarationLocations: true, deploymentPathLocations: true });
    expect(oracle.find(entry => entry.text === 'replica.leaf')).toMatchObject({
      file, target: lexical, declaration: { file, offset: leaf.range.offset },
      deploymentPath: [{ file, offset: replica.range.offset }, { file, offset: leaf.range.offset }],
    });
    const built = standaloneCatalogue(files);
    const entry = built.entries().find(candidate => candidate.text === 'replica.leaf')!;
    const role = 'deployment-relationship-endpoint';
    const offset = source.indexOf('replica.leaf');
    const end = offset + 'replica.leaf'.length;
    const sinkEnd = end + ' -> sink'.length;
    expect(built.uniqueWithin(file, role, { offset, end })).toBe(entry);
    expect(built.uniqueWithin('missing.c4', role, { offset, end })).toBeUndefined();
    expect(built.uniqueWithin(file, 'view-of', { offset, end })).toBeUndefined();
    expect(built.uniqueWithin(file, role, { offset, end: end - 1 })).toBeUndefined();
    expect(built.uniqueWithin(file, role, { offset, end: sinkEnd })).toBeUndefined();
    expect(built.physicalBinding(entry)).toEqual([replica, leaf]);
    expect(built.physicalBinding(entry, false)).toEqual([replica, leaf]);
    expect(built.physicalBinding(entry, true)).toEqual([prod, eu, replica, leaf]);
    expect(built.deploymentTargetBinding(lexical)).toEqual([prod, eu, replica, leaf]);
    expect(built.deploymentEndpointEvidence(built.entries().find(candidate => candidate.text === 'replica.missing')!)).toBeUndefined();
  });

  it('reports the locally resolved hop and each candidate of the complete deployment path', () => {
    const built = standaloneCatalogue({ [file]: source, [extra]: extension });
    const entry = built.entries().find(candidate => candidate.text === 'replica.leaf')!;
    expect(entry.target).toMatchObject(lexical);
    expect(built.deploymentEndpointEvidence(entry)).toEqual([
      ['lexical:prod.eu.replica', replica],
      ['logical:app.leaf', leaf],
      ['node:prod', prod],
      ['node:prod.eu', eu],
      ['instance:prod.eu.replica', replica],
      ['instance-of:app', instanceOf],
      ['logical:app', app],
      ['instance:prod.eu.replica', at(extra, extension, 'replica', '', ' = instanceOf')],
      ['instance-of:app', at(extra, extension, 'app', 'instanceOf ')],
      ['logical:app', app],
    ]);
    const header = built.entries().find(candidate => candidate.role === 'extend-node-target')!;
    expect(header.target).toMatchObject({ deployment: 'prod.eu' });
    expect(built.deploymentEndpointEvidence(header)).toBeUndefined();
  });

  it('does not prove a path when a second candidate has an unresolved instanceOf', () => {
    const built = standaloneCatalogue({ [file]: source, [extra]: extension.replace('instanceOf app', 'instanceOf absent') });
    const entry = built.entries().find(candidate => candidate.text === 'replica.leaf')!;
    expect(entry.target).toMatchObject(lexical);
    expect(built.deploymentEndpointEvidence(entry)).toBeUndefined();
  });
});

/** The compared tuple of a reference, `null` for an unresolved target. */
function tuple(reference: Pick<LinkedCatalogueReference, 'file' | 'offset' | 'text' | 'unmodelled'> & {
  role: LinkedCatalogueReference['role'] | CatalogueEntry['role'];
  target?: unknown;
}): string {
  return JSON.stringify([reference.file, reference.offset, reference.role, reference.text, reference.target ?? null, reference.unmodelled]);
}

/** The 1-based lines of the block opened on the line holding `marker`, through its closing brace. */
function blockLines(source: string, marker: string): Set<number> {
  const lines = source.split(/\r?\n/);
  const start = lines.findIndex((line) => line.includes(marker));
  expect(start, marker).toBeGreaterThanOrEqual(0);
  const indent = lines[start]!.length - lines[start]!.trimStart().length;
  let end = start + 1;
  while (end < lines.length && !lines[end]!.startsWith(`${' '.repeat(indent)}}`)) end++;
  return new Set(Array.from({ length: end - start + 1 }, (_, i) => start + i + 1));
}

/** The oracle's references of `file` on `lines`; there must be some. */
function referencesIn(references: LinkedCatalogueReference[], file: string, lines: Set<number>): LinkedCatalogueReference[] {
  const found = references.filter((r) => r.file === file && lines.has(r.line));
  expect(found.length, `${file}:${[...lines][0]}`).toBeGreaterThan(0);
  return found;
}

it('binds each physical declaration of a strict extend path containing a comment', async () => {
  const declarations = 'specification { element service deploymentNode zone }\n' +
    'model { a = service { x = service } }\n' +
    'deployment { zone p { zone x } }\n';
  const extensions = 'model { extend a./* note */x { child = service } }\n' +
    'deployment { extend p./* note */x { zone child } }\n';
  const files = { 'declarations.c4': declarations, 'extensions.c4': extensions };
  await expectValidLikeC4(files);
  const native = await linkedCatalogueReferences(files);
  const built = standaloneCatalogue(files);
  for (const { text, role, target, offsets } of [
    {
      text: 'a./* note */x', role: 'extend-element-target', target: { model: 'a.x' },
      offsets: [declarations.indexOf('a = service'), declarations.indexOf('x = service')],
    },
    {
      text: 'p./* note */x', role: 'extend-node-target', target: { deployment: 'p.x' },
      offsets: [declarations.indexOf('zone p') + 'zone '.length, declarations.indexOf('zone x') + 'zone '.length],
    },
  ]) {
    const offset = extensions.indexOf(text);
    const site = { file: 'extensions.c4', role, text, offset, target };
    expect(native).toContainEqual(expect.objectContaining(site));
    const entries = built.entries().filter(entry => entry.file === site.file && entry.role === role);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ ...site, end: offset + text.length });
    expect(built.physicalBinding(entries[0]!)?.map(({ file, range }) => [file, range.offset, range.end]))
      .toEqual(offsets.map(start => ['declarations.c4', start, start + 1]));
  }
});

describe('catalogue role coverage (row 2)', () => {
  it('finds every FR-001 role in LikeC4 on FX and their unresolved copies, then in the catalogue', async () => {
    // P: the fixtures are valid, generic, mixed in line endings, and loaded out of document order.
    for (const workspace of FX) {
      expect(Object.keys(workspace.files).length, workspace.name).toBeGreaterThan(0);
      await expectValidLikeC4(workspace.files, workspace.projects ? { projects: workspace.projects } : {});
      expect(Object.values(workspace.files).some((source) => source.includes('\r\n')), `${workspace.name} has a CRLF file`).toBe(true);
      const loadOrder = Object.keys(workspace.files);
      expect([...loadOrder].sort(compareNaturalHierarchically('/')), `${workspace.name} document order`).not.toEqual(loadOrder);
    }
    const names = async (workspace: Workspace): Promise<Set<string>> =>
      new Set((await linkedKindReferences(workspace.files)).flatMap((r) => (r.target === null ? [] : [`${r.kindType === 'tag' ? 'tag' : 'kind'}:${r.target}`])));
    const [catalogNames, flowsNames] = [await names(CATALOG), await names(FLOWS)];
    expect(catalogNames.size).toBeGreaterThan(0);
    expect(flowsNames.size).toBeGreaterThan(0);
    expect([...catalogNames].filter((name) => flowsNames.has(name)), 'kind and tag names shared by the two specifications').toEqual([]);

    const fxOracle = (await Promise.all(FX.map(oracle))).flat();
    const copiesOracle = (await Promise.all(UNRESOLVED.map(oracle))).flat();
    expect(ROLES.filter((role) => !fxOracle.some((r) => r.role === role)), 'roles missing in LikeC4 on FX').toEqual([]);
    expect(ROLES.filter((role) => !copiesOracle.some((r) => r.role === role)), 'roles missing in LikeC4 on the copies').toEqual([]);
    const extendTargets = copiesOracle.filter((r) => r.role === 'extend-element-target');
    expect(extendTargets.some((r) => r.target !== null), 'a resolved extend target').toBe(true);
    expect(extendTargets.some((r) => r.target === null), 'an unresolved extend target').toBe(true);

    const fxCatalogue = FX.flatMap((workspace) => catalogue(workspace.files));
    const copiesCatalogue = UNRESOLVED.flatMap((workspace) => catalogue(workspace.files));
    expect(ROLES.filter((role) => !fxCatalogue.some((e) => e.role === role)), 'roles missing in the catalogue on FX').toEqual([]);
    expect(ROLES.filter((role) => !copiesCatalogue.some((e) => e.role === role)), 'roles missing in the catalogue on the copies').toEqual([]);
  });
});

describe('recovered catalogue roles and linker parity', () => {
  it('checks the oracle facts the equality relies on', async () => {
    // P: an unresolved reference is null.
    const copy = await oracle(UNRESOLVED[0]!);
    expect(copy.find((r) => r.file === 'model10.c4' && r.role === 'extend-element-target' && r.text === 'shop.api')?.target).toBeNull();

    // Recovered dynamic step references have ordinary roles, even in a dropped branch.
    const flows = await oracle(FLOWS);
    const views = FLOWS.files['views2.c4']!;
    for (const marker of ['par {', "parallel 'Fan-out' {", "opt 'Maybe' {", "alt 'Outcome' {", 'try {']) {
      const references = referencesIn(flows, 'views2.c4', blockLines(views, marker));
      expect(references.length, marker).toBeGreaterThan(0);
      expect(references.map((r) => r.unmodelled), marker).not.toContain(true);
    }
    const global = referencesIn(flows, 'specification.c4', blockLines(FLOWS.files['specification.c4']!, 'global {'));
    expect(global.length).toBeGreaterThan(0);
    expect(global.map((r) => r.unmodelled)).not.toContain(true);
    expect(global.map((r) => r.role)).not.toContain('global-or-import');
    const stray = { name: 'refs-flows, stray when', files: edited(FLOWS.files, 'views2.c4', "    break 'Stop' {", "    when 'stray' {\n      client -> platform.api\n    }\n    break 'Stop' {") };
    expect(await validateLikeC4(stray.files)).not.toEqual([]);
    const strayWhen = referencesIn(await oracle(stray), 'views2.c4', blockLines(stray.files['views2.c4']!, "when 'stray' {"));
    expect(strayWhen.map(({ role, text, target, unmodelled }) => [role, text, target, unmodelled])).toEqual([
      ['step-endpoint', 'client', { model: 'client' }, false],
      ['step-endpoint', 'platform.api', { model: 'platform.api' }, false],
    ]);
    expect(catalogue(stray.files).filter((entry) => strayWhen.some((reference) => reference.file === entry.file && reference.offset === entry.offset)).map(tuple))
      .toEqual(strayWhen.map(tuple));
    const imports = (await oracle(IMPORT)).filter((r) => IMPORT.files[r.file]!.split(/\r?\n/)[r.line - 1]!.startsWith('import'));
    expect(imports.length).toBeGreaterThan(0);
    expect(imports.map((r) => r.unmodelled)).not.toContain(false);

    // The oracle and the earlier linker helpers agree on every shared role.
    for (const workspace of [CATALOG, FLOWS]) {
      // The legacy helpers read rule items in views and the deployment model only, but a `navigateTo`
      // everywhere: the other modelled references inside `global { }` (lc4m-15.32.1 D184) are outside
      // them and are left out of this comparison.
      const globalLines = (file: string): Set<number> => {
        const lines = new Set<number>();
        const source = workspace.files[file]!;
        source.split(/\r?\n/).forEach((line, i) => {
          if (/^\s*global\s*\{/.test(line)) for (const n of blockLines(source.split(/\r?\n/).slice(i).join('\n'), line.trim())) lines.add(n + i);
        });
        return lines;
      };
      const references = (await oracle(workspace)).filter((r) => r.role === 'navigate-to' || !globalLines(r.file).has(r.line));
      const legacy = (await linkedReferences(workspace.files)).map((r) => ({ ...r, group: r.role as string }));
      expect(
        unmatched(legacy, references, { instanceOf: ['instance-of'], extend: ['extend-node-target'], deploymentView: ['predicate-item', 'style-target'] }, [
          'instance-of',
          'extend-node-target',
        ]),
        `${workspace.name}: linkedReferences`,
      ).toEqual({ legacyOnly: [], oracleOnly: [] });
      const navigate = ['navigate-to'];
      const viewLegacy = (await linkedViewReferences(workspace.files)).map((r) => ({ ...r, group: r.role as string }));
      expect(
        unmatched(
          viewLegacy,
          references,
          {
            of: ['view-of'],
            extends: ['view-extends'],
            rule: ['predicate-item', 'style-target', 'rank-target'],
            step: ['step-endpoint'],
            elementWithNavigateTo: navigate,
            relationWithNavigateTo: navigate,
            stepNavigateTo: navigate,
            relationshipNavigateTo: navigate,
            deploymentRelationshipNavigateTo: navigate,
          },
          ['view-of', 'view-extends', 'predicate-item', 'rank-target', 'step-endpoint', 'navigate-to'],
        ),
        `${workspace.name}: linkedViewReferences`,
      ).toEqual({ legacyOnly: [], oracleOnly: [] });
    }
  });

  it.each([...FX, ...UNRESOLVED].map((workspace) => [workspace.name, workspace] as const))(
    'equals the oracle one to one on %s',
    async (_, workspace) => {
      const expected = (await oracle(workspace)).map(tuple).sort();
      expect(expected.length).toBeGreaterThan(0);
      expect(catalogue(workspace.files).map(tuple).sort()).toEqual(expected);
    },
  );
});

describe('unrecovered text stays outside the equality (row 4)', () => {
  const BROKEN = 'model {\n  a -> -> zork.zap\n}\n';

  it.each([CATALOG, FLOWS].map((workspace) => [workspace.name, workspace] as const))(
    'reports no entry for the unrecovered tokens of a broken file added to %s',
    async (_, workspace) => {
      // P: LikeC4's parser fails on the file and its parse tree covers neither identifier.
      const services = createLanguageServices({ ...NoFileSystem, ...NoLikeC4ManualLayouts }).likec4;
      const parsed = services.parser.LangiumParser.parse(BROKEN);
      expect(parsed.parserErrors.length).toBeGreaterThan(0);
      const leaves = [...CstUtils.streamCst(parsed.value.$cstNode!)].filter((node) => !('content' in node));
      const identifiers = services.parser.Lexer.tokenize(BROKEN).tokens.filter((t) => t.image === 'zork' || t.image === 'zap');
      expect(identifiers.map((t) => t.image)).toEqual(['zork', 'zap']);
      for (const token of identifiers) {
        expect(leaves.some((leaf) => leaf.offset <= token.startOffset && token.startOffset < leaf.end), token.image).toBe(false);
      }

      const files = { ...workspace.files, 'broken.c4': BROKEN };
      const references = await oracle({ name: workspace.name, files });
      const entries = catalogue(files);
      const covers = (r: { file: string; offset: number; text: string }): boolean =>
        r.file === 'broken.c4' && identifiers.some((t) => r.offset <= t.startOffset && t.startOffset < r.offset + r.text.length);
      expect(references.filter(covers), 'oracle entries on unrecovered tokens').toEqual([]);
      expect(entries.filter(covers).map(tuple), 'catalogue entries on unrecovered tokens').toEqual([]);
      const others = (list: Array<Parameters<typeof tuple>[0] & { file: string }>): string[] =>
        list.filter((r) => r.file !== 'broken.c4').map(tuple).sort();
      expect(others(references).length).toBeGreaterThan(0);
      expect(others([...entries])).toEqual(others(references));
    },
  );
});

describe('global and views-block references link as LikeC4 scopes them there (row 3)', () => {
  // LikeC4 offers a parentless name in a `global` block or a `views`-block style rule as an element,
  // then a deployment node, then an instance; the names below exist only in the deployment model,
  // and two dotted names hold whitespace or a comment after a dot.
  const DEPLOYED: Workspace = {
    name: 'refs-catalog, global and views-block references into the deployment model',
    files: {
      ...CATALOG.files,
      'deployment.c4': `${CATALOG.files['deployment.c4']}global {
  predicateGroup deployed {
    include prod
    include primary
    include api1
    include prod.primary.api1.handler
  }
  style deployedStyle primary {
    color red
  }
}
views {
  style secondary, api1 {
    color green
  }
  style prod.primary.api1.handler {
    color amber
  }
  style shop. api, shop./* note */db {
    color red
  }
}
`,
    },
  };
  // A root deployment node named like the root element `shop`: the element wins.
  const SAME_NAME: Workspace = {
    name: 'refs-catalog, an element and a deployment node of one name',
    files: {
      ...edited(CATALOG.files, 'deployment.c4', 'deployment {\n', 'deployment {\n  zone shop\n'),
      'shared-name.c4': 'global {\n  predicateGroup named {\n    include shop\n  }\n}\nviews {\n  style shop {\n    color red\n  }\n}\n',
    },
  };
  /**
   * Workspace, file, role, written text and the target LikeC4 links every such reference to.  Inside
   * `global { }` the items of a predicate group are `predicate-item`, the targets of a global style
   * `style-target` (lc4m-15.32.1 D184).
   */
  const EXPECTED: Array<[Workspace, string, string, string, unknown]> = [
    [DEPLOYED, 'deployment.c4', 'predicate-item', 'prod', { deployment: 'prod' }],
    [DEPLOYED, 'deployment.c4', 'predicate-item', 'primary', { deployment: 'prod.primary' }],
    [DEPLOYED, 'deployment.c4', 'predicate-item', 'api1', { deployment: 'prod.primary.api1' }],
    [DEPLOYED, 'deployment.c4', 'predicate-item', 'prod.primary.api1.handler', { deployment: 'prod.primary.api1', element: 'shop.api.handler' }],
    [DEPLOYED, 'deployment.c4', 'style-target', 'primary', { deployment: 'prod.primary' }],
    [DEPLOYED, 'deployment.c4', 'style-target', 'secondary', { deployment: 'prod.secondary' }],
    [DEPLOYED, 'deployment.c4', 'style-target', 'api1', { deployment: 'prod.primary.api1' }],
    [DEPLOYED, 'deployment.c4', 'style-target', 'prod.primary.api1.handler', { deployment: 'prod.primary.api1', element: 'shop.api.handler' }],
    [DEPLOYED, 'deployment.c4', 'style-target', 'shop. api', { model: 'shop.api' }],
    [DEPLOYED, 'deployment.c4', 'style-target', 'shop./* note */db', { model: 'shop.db' }],
    [SAME_NAME, 'shared-name.c4', 'predicate-item', 'shop', { model: 'shop' }],
    [SAME_NAME, 'shared-name.c4', 'style-target', 'shop', { model: 'shop' }],
  ];

  it.each(EXPECTED.map(([workspace, file, role, text, target]) => [`${role} '${text}'`, workspace.name, workspace, file, role, text, target] as const))(
    'checks the oracle fact: LikeC4 links every %s of %s as expected',
    async (_, __, workspace, file, role, text, target) => {
      const found = (await oracle(workspace)).filter((r) => r.file === file && r.role === role && r.text === text);
      expect(found.length, `${file} ${role} ${text}`).toBeGreaterThan(0);
      expect(found.map((r) => r.target)).toEqual(found.map(() => target));
    },
  );

  it.each([DEPLOYED, SAME_NAME].map((workspace) => [workspace.name, workspace] as const))('equals the oracle one to one on %s', async (_, workspace) => {
    const expected = (await oracle(workspace)).map(tuple).sort();
    expect(expected.length).toBeGreaterThan(0);
    expect(catalogue(workspace.files).map(tuple).sort()).toEqual(expected);
  });
});

describe('resolveAt agrees with LikeC4 at every place kind (row 77)', () => {
  /** The catalogue of `workspace`, parsed standalone. */
  const built = (workspace: Workspace): ReferenceCatalogue => {
    const documents = Object.entries(workspace.files).map(([file, source]) => ({ file, ast: new C4Parser().parse(source).ast }));
    return buildReferenceCatalogue(new WorkspaceIndex(documents), new DeploymentIndex(documents), new ViewIndex(documents));
  };
  /** A written reference text as a plain dotted name: whitespace and comments after a dot removed. */
  const plain = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '').replace(/\s+/g, '');
  /** The kind of place an entry is written at: its role and the construct whose scopes enclose it. */
  const placeKind = (entry: CatalogueEntry): string => {
    for (let up = entry.node.$container; up; up = up.$container) {
      if (PLACE_CONSTRUCTS.has(up.$type ?? '')) return `${entry.role} in ${up.$type}`;
    }
    return entry.role;
  };
  const PLACE_CONSTRUCTS: ReadonlySet<string> = new Set([
    'Element',
    'ExtendElement',
    'Model',
    'DeployedInstance',
    'DeploymentNode',
    'ExtendDeployment',
    'ModelDeployments',
    'ElementView',
    'DynamicView',
    'DeploymentView',
    'Globals',
    'ModelViews',
    'ImportsFromPoject',
  ]);

  it.each([...FX, ...UNRESOLVED].map((workspace) => [workspace.name, workspace] as const))(
    'resolves the text of every entry of %s to its target',
    (_, workspace) => {
      const catalogue = built(workspace);
      expect(catalogue.entries().length).toBeGreaterThan(0);
      const differing = catalogue
        .entries()
        .filter((entry) => JSON.stringify(catalogue.resolveAt(entry.place, plain(entry.text)) ?? null) !== JSON.stringify(entry.target ?? null))
        .map((entry) => `${entry.file}:${entry.line} ${entry.role} '${entry.text}'`);
      expect(differing).toEqual([]);
    },
  );

  /**
   * One entry per place kind whose target is an element, a node or an
   * instance, with the bare name, the last two segments and the full id of
   * its target as alternative texts.
   */
  const ALTERNATIVES = FX.flatMap((workspace) => {
    const seen = new Set<string>();
    const catalogue = built(workspace);
    return catalogue
      .entries()
      .flatMap((entry) => {
        const target = entry.target;
        if (target === undefined || 'view' in target || 'global' in target) return [];
        const kind = placeKind(entry);
        if (seen.has(kind)) return [];
        seen.add(kind);
        const id = 'model' in target ? target.model : target.element !== undefined ? `${target.deployment}.${target.element.split('.').pop()}` : target.deployment;
        const segments = id.split('.');
        const texts = [...new Set([segments.at(-1)!, segments.slice(-2).join('.'), id])];
        return texts.map((text) => [kind, text, workspace, catalogue, entry] as const);
      });
  });

  it('covers every place kind of the fixtures', () => {
    const kinds = new Set(ALTERNATIVES.map(([kind]) => kind));
    // P: the roles with element, node or instance targets are all there.
    for (const role of ROLES.filter((role) => !['navigate-to', 'view-extends', 'global-reference'].includes(role))) {
      expect([...kinds].some((kind) => kind.startsWith(`${role} `) || kind === role), role).toBe(true);
    }
    expect(kinds.size).toBeGreaterThan(ROLES.length);
  });

  it.each(ALTERNATIVES)(
    'resolves %s written as %s as LikeC4 links it there',
    async (_, text, workspace, catalogue, entry) => {
      const source = workspace.files[entry.file]!;
      const copy = { ...workspace.files, [entry.file]: source.slice(0, entry.offset) + text + source.slice(entry.end) };
      const linked = (await oracle({ ...workspace, files: copy })).filter(
        (r) => r.file === entry.file && r.offset === entry.offset,
      );
      expect(linked.map((r) => r.text)).toEqual([text]);
      expect(catalogue.resolveAt(entry.place, text) ?? null).toEqual(linked[0]!.target);
    },
    60_000,
  );
});

/**
 * Match legacy references with oracle references one to one on file, line,
 * text and target, an oracle role being allowed for each legacy role.
 * Returns the legacy references left without a partner, and the oracle
 * references of `complete` roles (those the legacy helper covers entirely)
 * left without one.
 */
function unmatched(
  legacy: Array<{ at: string; group: string; text: string; target: unknown }>,
  references: LinkedCatalogueReference[],
  allowed: Record<string, readonly string[]>,
  complete: readonly string[],
): { legacyOnly: string[]; oracleOnly: string[] } {
  const key = (at: string, text: string, target: unknown): string => JSON.stringify([at, text, target]);
  const pool = references.map((r) => ({ reference: r, key: key(`${r.file}:${r.line}`, r.text, r.target), used: false }));
  const legacyOnly: string[] = [];
  for (const item of legacy) {
    const roles = allowed[item.group] ?? [];
    const partner = pool.find((p) => !p.used && p.key === key(item.at, item.text, item.target) && roles.includes(p.reference.role));
    if (partner) partner.used = true;
    else legacyOnly.push(`${item.at} ${item.group} ${item.text}`);
  }
  const oracleOnly = pool
    .filter((p) => !p.used && complete.includes(p.reference.role))
    .map((p) => `${p.reference.file}:${p.reference.line} ${p.reference.role} ${p.reference.text}`);
  return { legacyOnly, oracleOnly };
}

describe('a view of an element whose descendant repeats the first segment (rows 3, 77)', () => {
  // `of a.b`: `a` is also the name of the unique descendant a.b.a, so resolving the path from its scope must not start there.
  const SHADOW: Workspace = {
    name: 'of-shadow',
    files: { 'm.c4': "specification {\n  element s\n}\nmodel {\n  a = s {\n    b = s {\n      a = s\n    }\n  }\n}\nviews {\n  view v of a.b {\n    include *\n  }\n}\n" },
  };

  it('equals the oracle one to one, the view of linked to a.b', async () => {
    await expectValidLikeC4(SHADOW.files);
    const references = await oracle(SHADOW);
    // P: LikeC4 links the view's of to a.b.
    expect(references.filter((r) => r.role === 'view-of').map((r) => r.target)).toEqual([{ model: 'a.b' }]);
    expect(catalogue(SHADOW.files).map(tuple).sort()).toEqual(references.map(tuple).sort());
  });

  it('resolves the text of the view of at its place to a.b', () => {
    const documents = Object.entries(SHADOW.files).map(([file, source]) => ({ file, ast: new C4Parser().parse(source).ast }));
    const built = buildReferenceCatalogue(new WorkspaceIndex(documents), new DeploymentIndex(documents), new ViewIndex(documents));
    const of = built.entries().filter((entry) => entry.role === 'view-of');
    expect(of).toHaveLength(1);
    expect(built.resolveAt(of[0]!.place, 'a.b')).toEqual({ model: 'a.b' });
  });
});

describe('recovered roles in a diagnosed parallel branch', () => {
  const NESTED: Workspace = {
    name: 'par-in-alt',
    files: {
      'm.c4': "specification {\n  element s\n}\nmodel {\n  a = s\n  b = s\n}\nviews {\n  dynamic view keep { a -> b }\n  dynamic view d {\n    a -> b\n    alt 'x' {\n      par {\n        b -> ghost { navigateTo keep }\n      }\n    }\n  }\n}\n",
    },
  };

  it('lists recovered endpoints and navigation at their own locations', async () => {
    const references = await oracle(NESTED);
    const source = NESTED.files['m.c4']!;
    expect(await validateLikeC4(NESTED.files)).not.toEqual([]);
    const inside = referencesIn(references, 'm.c4', blockLines(source, "alt 'x' {"));
    expect(inside.map(({ offset, role, text, target, unmodelled }) => [offset, role, text, target, unmodelled])).toEqual([
      [source.indexOf('b -> ghost'), 'step-endpoint', 'b', { model: 'b' }, false],
      [source.indexOf('ghost'), 'step-endpoint', 'ghost', null, false],
      [source.indexOf('navigateTo keep') + 'navigateTo '.length, 'navigate-to', 'keep', { view: 'keep' }, false],
    ]);
    expect(catalogue(NESTED.files).map(tuple).sort()).toEqual(references.map(tuple).sort());
  });
});

it('root and parallel reference catalogue keeps repeated step occurrences distinct', () => {
  const source = `specification { element s }
model { app = s { api = s } a = s b = s }
views {
  dynamic view d {
    a -> api
    par {
      api -> b
      a -> api -> a
    }
  }
}
`;
  const root = source.indexOf('a -> api\n');
  const parallel = source.indexOf('api -> b');
  const chain = source.indexOf('a -> api -> a');
  expect(catalogue({ 'm.c4': source }).filter(({ role }) => role === 'step-endpoint')
    .map(({ file, role, offset, end, text, target }) => [file, role, offset, end, text, target])).toEqual([
      ['m.c4', 'step-endpoint', root, root + 1, 'a', { model: 'a' }],
      ['m.c4', 'step-endpoint', root + 5, root + 8, 'api', { model: 'app.api' }],
      ['m.c4', 'step-endpoint', parallel, parallel + 3, 'api', { model: 'app.api' }],
      ['m.c4', 'step-endpoint', parallel + 7, parallel + 8, 'b', { model: 'b' }],
      ['m.c4', 'step-endpoint', chain, chain + 1, 'a', { model: 'a' }],
      ['m.c4', 'step-endpoint', chain + 5, chain + 8, 'api', { model: 'app.api' }],
      ['m.c4', 'step-endpoint', chain + 12, chain + 13, 'a', { model: 'a' }],
    ]);
});

describe('references to global definitions (row 12, lc4m-15.32.1)', () => {
  const STYLES: Workspace[] = [
    { name: 'styles-catalog', files: readFixture('styles-catalog') },
    { name: 'styles-flows', files: readFixture('styles-flows') },
  ];
  const [STYLES_CATALOG, STYLES_FLOWS] = STYLES as [Workspace, Workspace];
  /** Copies in which definitions are renamed (their references stop resolving) and an element view names a dynamic predicate group. */
  const STYLES_UNRESOLVED: Workspace[] = [
    {
      name: 'styles-catalog, unresolved',
      files: [
        ['spec.c4', 'style faded app.* {', 'style fadedGone app.* {'],
        ['views.c4', '    global predicate coreOnly\n    style * {', '    global predicate callers\n    style * {'],
      ].reduce((files, [file, from, to]) => edited(files, file!, from!, to!), STYLES_CATALOG.files),
    },
    {
      name: 'styles-flows, unresolved',
      files: [
        ['deployment.c4', 'dynamicPredicateGroup flowExtras {', 'dynamicPredicateGroup flowExtrasGone {'],
        ['platform.c4', 'styleGroup hotOnes {', 'styleGroup hotOnesGone {'],
      ].reduce((files, [file, from, to]) => edited(files, file!, from!, to!), STYLES_FLOWS.files),
    },
  ];
  const ALL = [...STYLES, ...STYLES_UNRESOLVED];

  it('catalogues every global predicate / global style reference with the target LikeC4 links, unresolved ones included', async () => {
    // FX-P: the styles fixtures are valid.
    for (const workspace of STYLES) await expectValidLikeC4(workspace.files);
    // P: an element view's `global predicate` to a dynamic predicate group is left unresolved by LikeC4's
    // linker; the dynamic view's reference to the same group resolves.
    const copy = await oracle(STYLES_UNRESOLVED[0]!);
    expect(copy.filter((r) => r.role === 'global-reference' && r.text === 'callers').map((r) => [r.file, r.target])).toEqual([
      ['views.c4', null],
      ['views.c4', { global: { namespace: 'predicate', name: 'callers' } }],
    ]);
    for (const workspace of ALL) {
      const expected = (await oracle(workspace)).filter((r) => r.role === 'global-reference');
      expect(expected.length, workspace.name).toBeGreaterThan(0);
      const entries = catalogue(workspace.files).filter((e) => e.role === 'global-reference');
      expect(entries.map(tuple), workspace.name).toEqual(expected.map(tuple));
    }
    // At any depth of a view and in `views`-block styles; resolved and unresolved.
    const entries = ALL.flatMap((workspace) => catalogue(workspace.files)).filter((e) => e.role === 'global-reference');
    const inside = (entry: CatalogueEntry, type: string): boolean => {
      for (let up = entry.node.$container; up; up = up.$container) if (up.$type === type) return true;
      return false;
    };
    expect(entries.some((e) => inside(e, 'ViewRuleGroup')), 'in a group').toBe(true);
    expect(entries.some((e) => e.node.$container?.$type === 'ModelViews'), 'in views-block styles').toBe(true);
    expect(entries.some((e) => inside(e, 'DynamicView')), 'in a dynamic view').toBe(true);
    expect(entries.some((e) => e.target === undefined), 'an unresolved reference').toBe(true);
    expect(entries.every((e) => e.statementClass === 'rule' && e.containers[0] === e.node), 'a rule of its own').toBe(true);
  });

  it('locates the authored name for each resolved global definition kind', () => {
    const { files } = STYLES_CATALOG;
    const catalogue = standaloneCatalogue(files);
    const entries = catalogue.entries().filter((entry) => entry.role === 'global-reference');
    for (const { file, keyword, name } of [
      { file: 'spec.c4', keyword: 'style ', name: 'faded' },
      { file: 'spec.c4', keyword: 'styleGroup ', name: 'muted' },
      { file: 'globals.c4', keyword: 'styleGroup ', name: 'emphasis' },
      { file: 'spec.c4', keyword: 'predicateGroup ', name: 'coreOnly' },
    ]) {
      const statement = files[file]!.indexOf(keyword + name);
      expect(statement, name).toBeGreaterThanOrEqual(0);
      const offset = statement + keyword.length;
      const references = entries.filter((entry) => entry.text === name);
      expect(references.length, name).toBeGreaterThan(0);
      for (const reference of references) {
        expect(catalogue.physicalBinding(reference)).toEqual([
          expect.objectContaining({ file, range: expect.objectContaining({ offset, end: offset + name.length }) }),
        ]);
      }
    }
  });

  it.each(ALL.map((workspace) => [workspace.name, workspace] as const))('equals the oracle one to one on %s', async (_, workspace) => {
    const expected = (await oracle(workspace)).map(tuple).sort();
    expect(expected.length).toBeGreaterThan(0);
    expect(catalogue(workspace.files).map(tuple).sort()).toEqual(expected);
  });
});
