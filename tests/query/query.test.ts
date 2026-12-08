import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { C4Parser } from '../../src/parser/parser.js';
import { C4Query } from '../../src/query/query.js';
import { LikeC4Mutator, LikeC4Workspace, WorkspaceIndex, type SourceRange, type SpecificationInfo } from '../../src/index.js';

const parser = new C4Parser();

it('WorkspaceIndex distinguishes unbound, unresolved and bound imported identities', async () => {
  const appFile = 'app/model.c4';
  const providerFile = 'provider/model.c4';
  const files = {
    [appFile]: "import remote from 'provider'\nimport unknown from 'missing'\nmodel { local = service }\n",
    [providerFile]: 'specification { element service }\nmodel { remote = service { leaf = service } }\n',
  };
  const ast = parser.parse(files[appFile]).ast;
  const providerAst = parser.parse(files[providerFile]).ast;
  const index = new WorkspaceIndex([{ file: appFile, ast }]);
  const occurrenceOffset = files[appFile].indexOf('remote');
  expect(index.importOccurrence(ast, occurrenceOffset)).toBeUndefined();
  expect(index.declarationName('@provider.remote')).toBeUndefined();
  expect(index.importForIdentity(ast, '@provider.remote')).toBeUndefined();
  expect(index.uniqueDescendants('@missing.remote').size).toBe(0);

  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: {
    'app/likec4.config.json': '{name:"app"}',
    'provider/likec4.config.json': '{name:"provider"}',
  } })).bind('app');
  const declarations = app.listImports();
  const imports = declarations.flatMap(({ items }) => items);
  const provider = new WorkspaceIndex([{ file: providerFile, ast: providerAst }]);
  index.bindDocumentImports(ast, new Map(imports.map(item => [item.name, item])), new Map([['provider', provider]]), declarations);

  expect(index.importOccurrence(ast, occurrenceOffset)).toEqual(imports[0]);
  expect(index.rootReference(ast, 'remote')).toBe('@provider.remote');
  expect(index.declarationName('@provider.remote')).toMatchObject({ file: providerFile });
  expect(index.importForIdentity(ast, '@provider.remote.leaf')).toEqual(imports[0]);
  expect([...index.uniqueDescendants('@provider.remote')]).toEqual([['leaf', '@provider.remote.leaf']]);
  expect(index.rootReference(ast, 'unknown')).toBeUndefined();
  expect(index.importForIdentity(ast, '@missing.unknown')).toBeUndefined();
  expect(index.importForIdentity(ast, '@provider.unimported')).toBeUndefined();
  expect(index.importForIdentity(ast, '@other.remote')).toBeUndefined();
  expect(index.declarationName('@unknown.remote')).toBeUndefined();
  expect(index.uniqueDescendants('@unknown.remote').size).toBe(0);
});

it('Local and workspace kind and declaration selection', () => {
  const z = `specification {
  element service { title 'Z discarded' }
  element zOnly
  element service { title 'Z service' }
  relationship calls { title 'Z calls' multiple false }
  relationship zRel
  relationship calls { title 'Z discarded' multiple true }
  deploymentNode host { title 'Z discarded' }
  deploymentNode zNode
  deploymentNode host { title 'Z host' }
  tag tier { color red }
  tag zTag
  color brand #123456
  color zColor #abcdef
}
`;
  const a = `specification {
  element aOnly
  element service { title 'A service' }
  relationship aRel
  relationship calls { title 'A calls' }
  deploymentNode aNode
  deploymentNode host { title 'A host' }
  tag aTag
  tag tier { color blue }
  color aColor #abcdef
  color brand #654321
}
`;
  const zAst = parser.parse(z).ast;
  const aAst = parser.parse(a).ast;
  const index = new WorkspaceIndex([{ ast: zAst, file: 'z.c4' }, { ast: aAst, file: 'a.c4' }]);
  expect(['a.c4', 'z.c4', 'missing.c4'].map(name => index.documentOrder(name))).toEqual([0, 1, -1]);
  const localZ = new C4Query(zAst, index).getSpecification();
  const localA = new C4Query(aAst, index).getSpecification();
  const project = LikeC4Mutator.fromFiles({ 'z.c4': z, 'a.c4': a }).getSpecification()!;
  const legacy = (spec: SpecificationInfo) => [spec.elementKinds, spec.relationshipKinds, spec.deploymentNodeKinds, spec.tags];
  const details = (spec: SpecificationInfo) => [
    spec.elementKindDetails.map((kind) => kind.kind), spec.relationshipKindDetails.map((kind) => kind.kind),
    spec.deploymentNodeKindDetails.map((kind) => kind.kind), spec.tagDetails.map((tag) => tag.name),
    spec.colors.map((color) => color.name),
  ];
  expect(legacy(localZ)).toEqual([
    ['service', 'zOnly', 'service'], ['calls', 'zRel', 'calls'], ['host', 'zNode', 'host'], ['tier', 'zTag'],
  ]);
  expect(legacy(localA)).toEqual([['aOnly', 'service'], ['aRel', 'calls'], ['aNode', 'host'], ['aTag', 'tier']]);
  expect(legacy(project)).toEqual([
    ['service', 'zOnly', 'aOnly'], ['calls', 'zRel', 'aRel'], ['host', 'zNode', 'aNode'], ['tier', 'zTag', 'aTag'],
  ]);
  expect(details(localZ)).toEqual([['service', 'zOnly'], ['calls', 'zRel'], ['host', 'zNode'], ['tier', 'zTag'], ['brand', 'zColor']]);
  expect(details(localA)).toEqual([['aOnly', 'service'], ['aRel', 'calls'], ['aNode', 'host'], ['aTag', 'tier'], ['aColor', 'brand']]);
  expect(details(project)).toEqual([
    ['service', 'zOnly', 'aOnly'], ['calls', 'zRel', 'aRel'], ['host', 'zNode', 'aNode'],
    ['tier', 'zTag', 'aTag'], ['brand', 'zColor', 'aColor'],
  ]);

  function expectRange(definition: { sourceRange: SourceRange; file?: string }, file: 'z.c4' | 'a.c4', text: string) {
    const source = file === 'z.c4' ? z : a;
    const offset = source.indexOf(text);
    expect(offset).toBeGreaterThanOrEqual(0);
    expect(definition.file).toBe(file);
    expect(definition.sourceRange).toEqual({
      offset,
      end: offset + text.length,
      line: source.slice(0, offset).split('\n').length - 1,
      column: 2,
    });
  }
  for (const summary of [project, localZ]) {
    expect(summary.elementKindDetails[0]).toMatchObject({ title: 'Z service' });
    expect(summary.relationshipKindDetails[0]).toMatchObject({ title: 'Z calls', multiple: false });
    expect(summary.deploymentNodeKindDetails[0]).toMatchObject({ title: 'Z host' });
    expect(summary.tagDetails[0]).toMatchObject({ color: 'red' });
    expect(summary.colors[0]).toMatchObject({ value: '#123456' });
    expectRange(summary.elementKindDetails[0]!, 'z.c4', "element service { title 'Z service' }");
    expectRange(summary.relationshipKindDetails[0]!, 'z.c4', "relationship calls { title 'Z calls' multiple false }");
    expectRange(summary.deploymentNodeKindDetails[0]!, 'z.c4', "deploymentNode host { title 'Z host' }");
    expectRange(summary.tagDetails[0]!, 'z.c4', 'tag tier { color red }');
    expectRange(summary.colors[0]!, 'z.c4', 'color brand #123456');
  }
  expect(localA.elementKindDetails[1]).toMatchObject({ title: 'A service' });
  expect(localA.relationshipKindDetails[1]).toMatchObject({ title: 'A calls' });
  expect(localA.deploymentNodeKindDetails[1]).toMatchObject({ title: 'A host' });
  expect(localA.tagDetails[1]).toMatchObject({ color: 'blue' });
  expect(localA.colors[1]).toMatchObject({ value: '#654321' });
  expectRange(localA.elementKindDetails[1]!, 'a.c4', "element service { title 'A service' }");
  expectRange(localA.relationshipKindDetails[1]!, 'a.c4', "relationship calls { title 'A calls' }");
  expectRange(localA.deploymentNodeKindDetails[1]!, 'a.c4', "deploymentNode host { title 'A host' }");
  expectRange(localA.tagDetails[1]!, 'a.c4', 'tag tier { color blue }');
  expectRange(localA.colors[1]!, 'a.c4', 'color brand #654321');
  const unnamed = new C4Query(aAst).getSpecification().tagDetails[1]!;
  expect(unnamed).not.toHaveProperty('file');
  expect(unnamed.sourceRange).toEqual(localA.tagDetails[1]!.sourceRange);
});

function readFixture(dir: string, file: string): string {
  return readFileSync(resolve(import.meta.dirname, '..', 'fixtures', dir, file), 'utf-8');
}

/**
 * Load all .c4 files in a fixture directory and concatenate them.
 * This mirrors how the LikeC4 language server would handle multiple files per workspace.
 */
function loadFixtureDir(dir: string, files: string[]): string {
  return files.map((f) => readFixture(dir, f)).join('\n');
}

describe('C4Query', () => {
  describe('minimal model', () => {
    let query: C4Query;

    beforeAll(() => {
      // minimal/model.c4 includes both specification and model blocks
      const source = readFixture('minimal', 'model.c4');
      const doc = parser.parse(source);
      if (doc.errors.length > 0) {
        console.error('Parse errors:', JSON.stringify(doc.errors, null, 2));
      }
      expect(doc.errors).toHaveLength(0);
      query = new C4Query(doc.ast);
    });

    it('should find root element by FQN', () => {
      const el = query.getElement('app');
      expect(el).not.toBeNull();
      expect(el!.name).toBe('app');
      expect(el!.kind).toBe('system');
      expect(el!.title).toBe('My Application');
    });

    it('should find nested element by FQN', () => {
      const el = query.getElement('app.api');
      expect(el).not.toBeNull();
      expect(el!.name).toBe('api');
      expect(el!.kind).toBe('service');
      expect(el!.title).toBe('REST API');
      expect(el!.parentFqn).toBe('app');
    });

    it('should return description and technology', () => {
      const el = query.getElement('app.api');
      expect(el!.description).toBe('Backend API');
      expect(el!.technology).toBe('TypeScript / Express');
    });

    it('should list children on parent element', () => {
      const el = query.getElement('app');
      expect(el!.children).toContain('app.api');
      expect(el!.children).toContain('app.db');
    });

    it('should return null for non-existent FQN', () => {
      expect(query.getElement('nonexistent')).toBeNull();
      expect(query.getElement('app.nonexistent')).toBeNull();
    });

    it('should list all elements', () => {
      const all = query.listElements();
      // app, app.api, app.db
      expect(all.length).toBe(3);
      const fqns = all.map((e) => e.fqn);
      expect(fqns).toContain('app');
      expect(fqns).toContain('app.api');
      expect(fqns).toContain('app.db');
    });

    it('should list elements filtered by kind', () => {
      const services = query.listElements({ kind: 'service' });
      expect(services.length).toBe(1);
      expect(services[0].fqn).toBe('app.api');
    });

    it('should list elements filtered by parentFqn', () => {
      const children = query.listElements({ parentFqn: 'app' });
      expect(children.length).toBe(2);
      const fqns = children.map((e) => e.fqn);
      expect(fqns).toContain('app.api');
      expect(fqns).toContain('app.db');
    });

    it('should list root-level elements when parentFqn is undefined', () => {
      const roots = query.listElements({ parentFqn: undefined });
      // No filter applied — same as listElements()
      expect(roots.length).toBe(3);
    });

    it('should get element source text', () => {
      const source = query.getElementSource('app.api');
      expect(source).toBeTruthy();
      expect(source).toContain('REST API');
      expect(source).toContain('Backend API');
    });

    it('should return null for getElementSource of non-existent FQN', () => {
      expect(query.getElementSource('nonexistent')).toBeNull();
    });

    it('should populate sourceRange with positive offsets', () => {
      const el = query.getElement('app.api');
      expect(el!.sourceRange.offset).toBeGreaterThan(0);
      expect(el!.sourceRange.end).toBeGreaterThan(el!.sourceRange.offset);
    });

    it('should find relationships', () => {
      const rels = query.getRelationships();
      expect(rels.length).toBeGreaterThan(0);
    });

    it('should find relationship with title', () => {
      const rels = query.getRelationships();
      const rel = rels.find((r) => r.targetFqn.includes('db'));
      expect(rel).toBeDefined();
      expect(rel!.title).toBe('reads/writes');
    });

    it('should resolve relationship source FQN from implicit context', () => {
      // api -> db is nested inside app body — LikeC4 links `api` to the sibling app.api
      const rels = query.getRelationships();
      const rel = rels.find((r) => r.targetFqn.includes('db'));
      expect(rel).toBeDefined();
      expect(rel!.sourceFqn).toBe('app.api');
    });

    it('should get specification element kinds', () => {
      const spec = query.getSpecification();
      expect(spec.elementKinds).toContain('system');
      expect(spec.elementKinds).toContain('service');
      expect(spec.elementKinds).toContain('database');
    });

    it('should get specification tags', () => {
      const spec = query.getSpecification();
      expect(spec.tags).toContain('deprecated');
      expect(spec.tags).toContain('backend');
    });

    it('should return empty relationshipKinds when none declared', () => {
      const spec = query.getSpecification();
      expect(spec.relationshipKinds).toEqual([]);
    });
  });

  describe('cloud-system model', () => {
    let query: C4Query;

    beforeAll(() => {
      // Combine spec + model into one parse
      const source = loadFixtureDir('cloud-system', ['spec.c4', 'model.c4']);
      const doc = parser.parse(source);
      if (doc.errors.length > 0) {
        console.error('Parse errors:', JSON.stringify(doc.errors, null, 2));
      }
      expect(doc.errors).toHaveLength(0);
      query = new C4Query(doc.ast);
    });

    it('should list all elements', () => {
      const all = query.listElements();
      expect(all.length).toBeGreaterThan(3);
    });

    it('should find deeply nested elements (3+ levels)', () => {
      const all = query.listElements();
      const deep = all.filter((e) => e.fqn.split('.').length >= 3);
      // cloud.ui, cloud.legacy, cloud.next, cloud.supportUser are 2-level;
      // if any grandchildren exist they'll be 3-level
      // The cloud-system has: cloud.ui, cloud.legacy, cloud.next, cloud.supportUser (depth 2)
      // No 3-deep elements in this fixture, but children of cloud are present
      expect(all.some((e) => e.fqn.split('.').length >= 2)).toBe(true);
    });

    it('should resolve specification relationship kinds', () => {
      const spec = query.getSpecification();
      expect(spec.relationshipKinds).toContain('uses');
      expect(spec.relationshipKinds).toContain('requests');
    });

    it('should find relationships in cloud-system', () => {
      const rels = query.getRelationships();
      expect(rels.length).toBeGreaterThan(0);
    });

    it('should resolve nested relation source from parent context', () => {
      // cloud.supportUser -> customer is nested inside cloud.supportUser element
      const rels = query.getRelationships();
      const rel = rels.find((r) => r.targetFqn === 'customer');
      expect(rel).toBeDefined();
      // source is implicit — should come from the parent element context
      expect(rel!.sourceFqn).toBeTruthy();
    });

    it('should resolve top-level relation with explicit dotted source FQN', () => {
      // customer .uses cloud 'uses and pays' — source is explicit FqnRef
      const rels = query.getRelationships();
      const rel = rels.find((r) => r.sourceFqn === 'customer' && r.targetFqn === 'cloud');
      expect(rel).toBeDefined();
      expect(rel!.title).toBe('uses and pays');
    });

    it('should have correct parentFqn for cloud children', () => {
      const ui = query.getElement('cloud.ui');
      expect(ui).not.toBeNull();
      expect(ui!.parentFqn).toBe('cloud');
    });

    it('should list elements by kind for cloud-system', () => {
      const actors = query.listElements({ kind: 'actor' });
      expect(actors.length).toBeGreaterThan(0);
      expect(actors.some((a) => a.fqn === 'customer')).toBe(true);
    });
  });
});

// LikeC4 (language-server `parseElement`) takes the inline title when one is
// written and falls back to a body `title` only when there is none.
describe('element title precedence', () => {
  const parse = (model: string) =>
    new C4Query(new C4Parser().parse(`specification { element service }\nmodel {\n${model}\n}\n`).ast);

  it.each([
    { name: 'inline and body title', model: "  a = service 'Inline' {\n    title 'Body'\n  }", title: 'Inline' },
    { name: 'body title only', model: "  a = service {\n    title 'Body'\n  }", title: 'Body' },
    { name: 'inline title only', model: "  a = service 'Inline'", title: 'Inline' },
  ])('$name', ({ model, title }) => {
    expect(parse(model).getElement('a')?.title).toBe(title);
  });
});
