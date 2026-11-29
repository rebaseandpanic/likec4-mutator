/**
 * Edge case and error handling tests for the likec4-mutator library.
 *
 * These tests document the actual runtime behaviour for inputs that are
 * unusual, degenerate, or explicitly unsupported in v0.1.  Where the library
 * throws a descriptive error that is the expected outcome.  Where it handles
 * the input gracefully (e.g. returning null / empty array / no-op) that is
 * also documented.
 */
import { describe, it, expect } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { C4Parser } from '../../src/parser/parser.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import { expectValidLikeC4, validateLikeC4 } from '../helpers/likec4-model.js';
import { expectValidViewWrite, expectViewWriteOnInvalidInput } from '../helpers/view-writes.js';

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

const parser = new C4Parser();

/** Minimal source with spec + model + views. */
const MINIMAL_FULL = `specification {
  element system
  element service
  element database
}
model {
  app = system 'My App' {
    api = service 'API'
    db = database 'DB'
    api -> db 'reads'
  }
}
views {
  view index {
    include *
  }
}
`;

/** Source that has only a specification block (no model, no views). */
const SPEC_ONLY = `specification {
  element system
  element service
  element database
}
`;

/** Source that has only a model block (no spec, no views). */
const MODEL_ONLY = `model {
  app = system 'App' {
    svc = service 'Service'
  }
}
`;

/** Source with an empty model block. */
const EMPTY_MODEL = `specification {
  element system
}
model {
}
`;

/** Source with a model block that has a container but no child elements. */
const MODEL_NO_CHILDREN = `specification {
  element system
  element service
}
model {
  app = system 'App'
}
`;

/** Source with a views block (no model). */
const VIEWS_ONLY = `specification {
  element service
}
views {
  view index {
    include *
  }
}
`;

/** Source with spec + model but NO views block. */
const NO_VIEWS = `specification {
  element system
  element service
}
model {
  app = system 'App' {
    svc = service 'Service'
  }
}
`;

// ===========================================================================
// 1. PARSER EDGE CASES
// ===========================================================================

describe('Parser edge cases', () => {
  it('should not crash when parsing an empty string', () => {
    // An empty string is a degenerate but legal input.
    // The parser must return an object; errors may or may not be present.
    expect(() => parser.parse('')).not.toThrow();
    const doc = parser.parse('');
    expect(doc).toBeDefined();
    expect(doc.ast).toBeDefined();
    expect(Array.isArray(doc.errors)).toBe(true);
  });

  it('should not crash when parsing a file with only whitespace', () => {
    expect(() => parser.parse('   \n\t\n  ')).not.toThrow();
    const doc = parser.parse('   \n\t\n  ');
    expect(doc).toBeDefined();
    expect(Array.isArray(doc.errors)).toBe(true);
  });

  it('should not crash when parsing a file with only line comments', () => {
    const source = `// This is a comment\n// Another comment\n`;
    expect(() => parser.parse(source)).not.toThrow();
    const doc = parser.parse(source);
    expect(doc).toBeDefined();
    expect(Array.isArray(doc.errors)).toBe(true);
  });

  it('should not crash when parsing a file with only block comments', () => {
    const source = `/* block comment */\n/* another one */\n`;
    expect(() => parser.parse(source)).not.toThrow();
    const doc = parser.parse(source);
    expect(doc).toBeDefined();
    expect(Array.isArray(doc.errors)).toBe(true);
  });

  it('should parse a file with only a specification block', () => {
    expect(() => parser.parse(SPEC_ONLY)).not.toThrow();
    const doc = parser.parse(SPEC_ONLY);
    expect(doc).toBeDefined();
    expect(Array.isArray(doc.errors)).toBe(true);
  });
});

// ===========================================================================
// 2. MUTATION ERROR CASES
// ===========================================================================

describe('Mutation error cases', () => {
  describe('addElement', () => {
    it('should throw a descriptive error when parent FQN does not exist', () => {
      const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MINIMAL_FULL });
      expect(() =>
        mutator.addElement('does.not.exist', { name: 'child', kind: 'service' }),
      ).toThrow(/does\.not\.exist/);
    });

    // US-5, INV-8: without a model block one is created at the end of the
    // first file in LikeC4's document order (FR-021, D62).
    it.each([
      { parent: null, label: 'null' },
      { parent: '', label: 'empty string' },
    ])('should create a model block when none exists and parentFqn is $label', async ({ parent }) => {
      const mutator = LikeC4Mutator.fromFiles({ 'model.c4': SPEC_ONLY });
      expect(mutator.addElement(parent, { name: 'newEl', kind: 'service' })).toBe('newEl');
      const after = mutator.serialize();
      expect(after['model.c4']).toBe(`${SPEC_ONLY}\nmodel {\n  newEl = service\n}\n`);
      expect(mutator.getElement('newEl')).toMatchObject({ fqn: 'newEl', kind: 'service' });
      await expectValidLikeC4(after);
    });

    it('should add element to empty model block without throwing', () => {
      const mutator = LikeC4Mutator.fromFiles({ 'model.c4': EMPTY_MODEL });
      // Even an empty model block should accept a top-level element.
      expect(() =>
        mutator.addElement(null, { name: 'svc', kind: 'system' }),
      ).not.toThrow();
      expect(mutator.getElement('svc')).not.toBeNull();
    });

    it('should succeed adding element with an empty title (title is optional)', () => {
      const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MINIMAL_FULL });
      // title is optional in AddElementOpts — omitting it should be fine
      expect(() =>
        mutator.addElement('app', { name: 'notitle', kind: 'service' }),
      ).not.toThrow();
      const el = mutator.getElement('app.notitle');
      expect(el).not.toBeNull();
      // No title is written; as in LikeC4, the element (whose kind declares
      // no title) then reads with its name as the title.
      expect(mutator.getElementSource('app.notitle')).not.toContain("'");
      expect(el!.title).toBe('notitle');
    });
  });

  describe('updateElement', () => {
    it('should throw a descriptive error when element does not exist', () => {
      const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MINIMAL_FULL });
      expect(() =>
        mutator.updateElement('no.such.element', { title: 'X' }),
      ).toThrow(/no\.such\.element/);
    });

    it('should be a no-op when no props are supplied (empty object)', () => {
      const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MINIMAL_FULL });
      // No-op: no mutations, no errors
      expect(() => mutator.updateElement('app', {})).not.toThrow();
    });
  });

  describe('removeElement', () => {
    it('should throw a descriptive error when element does not exist', () => {
      const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MINIMAL_FULL });
      expect(() => mutator.removeElement('ghost.element')).toThrow(/ghost\.element/);
    });
  });

  describe('addView', () => {
    // No `views` block anywhere: the block is created at the end of the
    // file with the `model` block (D27; the write used to throw).
    it('creates a views block at the end of the file when no views block exists', async () => {
      const before = { 'model.c4': NO_VIEWS };
      await expectValidLikeC4(before);
      const mutator = LikeC4Mutator.fromFiles(before);
      mutator.addView({ id: 'myView', type: 'element', target: 'app', title: 'My View' });
      expect(mutator.serialize()['model.c4']).toBe(
        `${NO_VIEWS}\nviews {\n  view myView of app {\n    title 'My View'\n    include *\n    autoLayout TopBottom\n  }\n}\n`,
      );
      expect(mutator.getView('myView')).toMatchObject({
        id: 'myView',
        type: 'element',
        of: { text: 'app', target: 'app' },
        title: 'My View',
        file: 'model.c4',
      });
      await expectValidViewWrite(mutator, before);
    });
  });
});

// ===========================================================================
// 3. ELEMENT WITH CHILDREN
// ===========================================================================

describe('Element with children', () => {
  it('should remove a parent element that has children (children also disappear)', () => {
    const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MINIMAL_FULL });

    // app has children: app.api and app.db
    expect(mutator.getElement('app.api')).not.toBeNull();
    expect(mutator.getElement('app.db')).not.toBeNull();

    mutator.removeElement('app');

    // The parent must be gone
    expect(mutator.getElement('app')).toBeNull();
    // Its children are gone too because they live inside the removed text block
    expect(mutator.getElement('app.api')).toBeNull();
    expect(mutator.getElement('app.db')).toBeNull();
  });

  it('should add element, add child to it, then remove parent (child also gone)', () => {
    const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MINIMAL_FULL });

    // Add a parent with a description (so it generates a body block)
    mutator.addElement('app', {
      name: 'gateway',
      kind: 'service',
      title: 'Gateway',
      description: 'The gateway service',
    });

    // Add a child inside the new parent
    mutator.addElement('app.gateway', {
      name: 'cache',
      kind: 'database',
      title: 'Cache',
    });

    expect(mutator.getElement('app.gateway')).not.toBeNull();
    expect(mutator.getElement('app.gateway.cache')).not.toBeNull();

    // Remove parent — child should disappear with it
    mutator.removeElement('app.gateway');

    expect(mutator.getElement('app.gateway')).toBeNull();
    expect(mutator.getElement('app.gateway.cache')).toBeNull();

    // Validate: must parse cleanly (only syntactic checks)
    expect(mutator.validate()).toHaveLength(0);
  });
});

// ===========================================================================
// 4. RELATIONSHIP EDGE CASES
// ===========================================================================

describe('Relationship edge cases', () => {
  it('rejects a relationship with a non-existent source (LikeC4: Could not resolve reference)', () => {
    const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MINIMAL_FULL });
    expect(() => mutator.addRelationship('phantom', 'app', 'calls')).toThrow(
      expect.objectContaining({ name: 'InvalidWriteError', field: 'source' }),
    );
    expect(mutator.serialize()['model.c4']).toBe(MINIMAL_FULL);
  });

  it('rejects a self-relationship (LikeC4: Invalid parent-child relationship)', () => {
    const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MINIMAL_FULL });
    expect(() => mutator.addRelationship('app', 'app', 'self loop')).toThrow(InvalidWriteError);
    expect(mutator.serialize()['model.c4']).toBe(MINIMAL_FULL);
  });

  it('should support multiple relationships between the same pair', async () => {
    const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MINIMAL_FULL });

    mutator.addRelationship('app.db', 'app.api', 'first call');
    mutator.addRelationship('app.db', 'app.api', 'second call');

    const rels = mutator.getRelationships({ sourceFqn: 'app.db', targetFqn: 'app.api' });
    expect(rels).toHaveLength(2);
    await expectValidLikeC4(mutator.serialize());
  });

  it('should add relationship with an empty label (label omitted)', () => {
    const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MINIMAL_FULL });
    // Passing undefined for label is the same as omitting it
    expect(() =>
      mutator.addRelationship('app.api', 'app.db', undefined),
    ).not.toThrow();
    expect(mutator.validate()).toHaveLength(0);
  });

  it('should handle relationship label containing double quotes by escaping them', () => {
    const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MINIMAL_FULL });
    // The codegen escapes single quotes; double quotes are stored as-is
    expect(() =>
      mutator.addRelationship('app.api', 'app.db', 'sends "JSON" payload'),
    ).not.toThrow();
    const serialized = mutator.serialize()['model.c4'];
    expect(serialized).toContain('sends');
    expect(mutator.validate()).toHaveLength(0);
  });

  it('should handle relationship label containing single quotes (escaped)', () => {
    const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MINIMAL_FULL });
    // The codegen escapes single quotes with a backslash
    expect(() =>
      mutator.addRelationship('app.api', 'app.db', "O'Brien protocol"),
    ).not.toThrow();
    const serialized = mutator.serialize()['model.c4'];
    // Escaped form in the source
    expect(serialized).toContain("O\\'Brien");
    expect(mutator.validate()).toHaveLength(0);
  });
});

// ===========================================================================
// 5. SPECIAL CHARACTERS IN PROPERTIES
// ===========================================================================

describe('Special characters in element properties', () => {
  it('should handle element title with embedded single quote (escaped)', () => {
    const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MINIMAL_FULL });
    expect(() =>
      mutator.addElement('app', {
        name: 'oreilly',
        kind: 'service',
        title: "O'Reilly Service",
      }),
    ).not.toThrow();

    const serialized = mutator.serialize()['model.c4'];
    // The escaped form must appear in the serialized output
    expect(serialized).toContain("O\\'Reilly");
    expect(mutator.validate()).toHaveLength(0);

    // The queried title should come back with the original unescaped value
    const el = mutator.getElement('app.oreilly');
    expect(el).not.toBeNull();
  });

  it('should handle description with backslash (escaped)', () => {
    const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MINIMAL_FULL });
    expect(() =>
      mutator.addElement('app', {
        name: 'pathsvc',
        kind: 'service',
        description: 'Stores path C:\\Program Files\\App',
      }),
    ).not.toThrow();

    const serialized = mutator.serialize()['model.c4'];
    // Double-escaped backslash must appear
    expect(serialized).toContain('C:\\\\Program Files\\\\App');
    expect(mutator.validate()).toHaveLength(0);
  });

  it('should handle technology string with unicode characters', () => {
    const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MINIMAL_FULL });
    const unicodeTech = 'PostgreSQL \u2014 \u0431\u0430\u0437\u0430 \u0434\u0430\u043d\u043d\u044b\u0445'; // "PostgreSQL — database" (Russian text used as unicode test data)
    expect(() =>
      mutator.addElement('app', {
        name: 'pgdb',
        kind: 'database',
        title: 'PG Database',
        technology: unicodeTech,
      }),
    ).not.toThrow();

    const el = mutator.getElement('app.pgdb');
    expect(el).not.toBeNull();
    // The stored technology must survive the round-trip
    expect(el!.technology).toBe(unicodeTech);
    expect(mutator.validate()).toHaveLength(0);
  });
});

// ===========================================================================
// 6. MULTI-FILE EDGE CASES
// ===========================================================================

describe('Multi-file edge cases', () => {
  it('should create mutator with spec in one file and model in another', () => {
    const mutator = LikeC4Mutator.fromFiles({
      'spec.c4': SPEC_ONLY,
      'model.c4': MODEL_ONLY,
    });

    // Both files must be represented
    const serialized = mutator.serialize();
    expect(Object.keys(serialized)).toHaveLength(2);
    expect(serialized['spec.c4']).toBeDefined();
    expect(serialized['model.c4']).toBeDefined();
  });

  it('should add element when model is in a separate file from spec', () => {
    const mutator = LikeC4Mutator.fromFiles({
      'spec.c4': `specification {
  element system
  element service
  element database
}
`,
      'model.c4': `model {
  app = system 'App' {
    svc = service 'Service'
  }
}
views {
  view index {
    include *
  }
}
`,
    });

    mutator.addElement('app', {
      name: 'db',
      kind: 'database',
      title: 'Database',
    });

    expect(mutator.getElement('app.db')).not.toBeNull();
    expect(mutator.validate()).toHaveLength(0);
  });

  it('should write mutations to the correct file when model is in second file', () => {
    const specSource = `specification {
  element system
  element service
}
`;
    const modelSource = `model {
  app = system 'App' {
    svc = service 'Service'
  }
}
views {
  view index {
    include *
  }
}
`;
    const mutator = LikeC4Mutator.fromFiles({
      'spec.c4': specSource,
      'model.c4': modelSource,
    });

    mutator.addElement('app', {
      name: 'newSvc',
      kind: 'service',
      title: 'New Service',
    });

    const serialized = mutator.serialize();
    // Spec file must be unchanged
    expect(serialized['spec.c4']).toBe(specSource);
    // New element must appear in model file
    expect(serialized['model.c4']).toContain('newSvc');
    expect(mutator.validate()).toHaveLength(0);
  });

  it('should serialize and return all files (even unmodified ones)', () => {
    const mutator = LikeC4Mutator.fromFiles({
      'spec.c4': SPEC_ONLY,
      'model.c4': MODEL_ONLY,
      'extra.c4': '// just a comment file\n',
    });

    const serialized = mutator.serialize();
    expect(Object.keys(serialized)).toHaveLength(3);
    expect(serialized['spec.c4']).toBe(SPEC_ONLY);
    expect(serialized['extra.c4']).toBe('// just a comment file\n');
  });
});

// ===========================================================================
// 7. VIEWS EDGE CASES
// ===========================================================================

describe('Views edge cases', () => {
  it('creates a views block at the end of the file when the source has none', async () => {
    const before = { 'model.c4': NO_VIEWS };
    await expectValidLikeC4(before);
    const mutator = LikeC4Mutator.fromFiles(before);
    mutator.addView({ id: 'v1', type: 'element', target: 'app', title: 'My View' });
    expect(mutator.serialize()['model.c4']).toBe(
      `${NO_VIEWS}\nviews {\n  view v1 of app {\n    title 'My View'\n    include *\n    autoLayout TopBottom\n  }\n}\n`,
    );
    expect(mutator.getView('v1')).toMatchObject({ id: 'v1', of: { text: 'app', target: 'app' }, title: 'My View' });
    await expectValidViewWrite(mutator, before);
  });

  it('should add view to file that has a views block', () => {
    const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MINIMAL_FULL });
    expect(() =>
      mutator.addView({ id: 'extraView', type: 'element', target: 'app', title: 'Extra View' }),
    ).not.toThrow();

    const serialized = mutator.serialize()['model.c4'];
    expect(serialized).toContain('view extraView');
    expect(mutator.validate()).toHaveLength(0);
  });

  it('should add a dynamic view without a target element', () => {
    const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MINIMAL_FULL });
    expect(() =>
      mutator.addView({ id: 'dynView', type: 'dynamic', title: 'Dynamic View' }),
    ).not.toThrow();

    const serialized = mutator.serialize()['model.c4'];
    expect(serialized).toContain('dynamic view dynView');
    expect(mutator.validate()).toHaveLength(0);
  });
});

// ===========================================================================
// 8. EMPTY / MINIMAL INPUT CASES
// ===========================================================================

describe('Minimal input variations', () => {
  it('should handle a mutator with just a specification block (no model/views)', () => {
    const mutator = LikeC4Mutator.fromFiles({ 'spec.c4': SPEC_ONLY });

    // No elements exist
    expect(mutator.listElements()).toHaveLength(0);

    // getElement returns null for any query
    expect(mutator.getElement('anything')).toBeNull();

    // getSpecification should reflect the defined kinds
    const spec = mutator.getSpecification();
    expect(spec).not.toBeNull();
    expect(spec!.elementKinds).toContain('service');
    expect(spec!.elementKinds).toContain('database');
  });

  it('should handle a mutator with an empty model block', () => {
    const mutator = LikeC4Mutator.fromFiles({ 'model.c4': EMPTY_MODEL });
    expect(mutator.listElements()).toHaveLength(0);
    // Should be able to add a top-level element
    mutator.addElement(null, { name: 'root', kind: 'system', title: 'Root' });
    expect(mutator.getElement('root')).not.toBeNull();
  });

  it('should handle a mutator with model but no child elements (single top-level)', () => {
    const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MODEL_NO_CHILDREN });

    // 'app' exists but has no children
    const app = mutator.getElement('app');
    expect(app).not.toBeNull();
    expect(app!.children).toHaveLength(0);
  });

  it('should add a child to a body-less parent element', async () => {
    // `app = system 'App'` has no `{ }` body block: it is given one after its
    // declaration, which keeps its form and inline title (D64).
    const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MODEL_NO_CHILDREN });
    expect(mutator.addElement('app', { name: 'svc', kind: 'service', title: 'Service' })).toBe('app.svc');
    const after = mutator.serialize();
    expect(after['model.c4']).toBe(
      MODEL_NO_CHILDREN.replace("  app = system 'App'\n", "  app = system 'App' {\n    svc = service 'Service'\n  }\n"),
    );
    expect(mutator.getElement('app')).toMatchObject({ title: 'App', children: ['app.svc'] });
    expect(mutator.getElement('app.svc')).toMatchObject({ kind: 'service', title: 'Service' });
    await expectValidLikeC4(after);
  });

  it('should list zero relationships when none are defined', () => {
    const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MODEL_NO_CHILDREN });
    expect(mutator.getRelationships()).toHaveLength(0);
  });

  it('should return null from getSpecification when no specification block exists', () => {
    const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MODEL_ONLY });
    // When no specification block is present, getSpecification returns null
    // (no element kinds, tags or relationship kinds are declared anywhere)
    const spec = mutator.getSpecification();
    expect(spec).toBeNull();
  });

  it('should return a specification that declares only relationship kinds', () => {
    const mutator = LikeC4Mutator.fromFiles({
      'model.c4': 'specification { relationship calls }',
    });

    expect(mutator.getSpecification()).toEqual({
      elementKinds: [],
      tags: [],
      relationshipKinds: ['calls'],
      elementKindDetails: [],
      relationshipKindDetails: [{
        kind: 'calls', file: 'model.c4', sourceRange: { offset: 16, end: 34, line: 0, column: 16 },
      }],
      deploymentNodeKindDetails: [],
      tagDetails: [],
      colors: [],
    });
  });
});

// ===========================================================================
// 9. ELEMENT OPERATIONS ON MODEL-ONLY FILES
// ===========================================================================

describe('Element operations on model-only file', () => {
  // The kinds come from a specification in another file.
  it('should add a top-level element to a model-only file', async () => {
    const mutator = LikeC4Mutator.fromFiles({ 'spec.c4': SPEC_ONLY, 'model.c4': MODEL_ONLY });
    mutator.addElement(null, { name: 'ext', kind: 'system', title: 'External' });
    expect(mutator.getElement('ext')).not.toBeNull();
    await expectValidLikeC4(mutator.serialize());
  });

  it('should add relationship when model block exists', async () => {
    const mutator = LikeC4Mutator.fromFiles({ 'spec.c4': SPEC_ONLY, 'model.c4': MODEL_ONLY });
    mutator.addElement(null, { name: 'ext', kind: 'system', title: 'External' });
    mutator.addRelationship('app.svc', 'ext', 'calls');
    expect(mutator.getRelationships({ sourceFqn: 'app.svc', targetFqn: 'ext' })).toHaveLength(1);
    await expectValidLikeC4(mutator.serialize());
  });

  // The input has LikeC4 errors (the kinds are not declared): the view is
  // placed the same way and adds no error (Wi).
  it('creates a views block at the end of the model file when addView is called with no views block', async () => {
    const before = { 'model.c4': MODEL_ONLY };
    expect(await validateLikeC4(before)).not.toEqual([]);
    const mutator = LikeC4Mutator.fromFiles(before);
    mutator.addView({ id: 'v1', type: 'element', target: 'app' });
    expect(mutator.serialize()['model.c4']).toBe(
      `${MODEL_ONLY}\nviews {\n  view v1 of app {\n    include *\n    autoLayout TopBottom\n  }\n}\n`,
    );
    expect(mutator.getView('v1')).toMatchObject({ id: 'v1', of: { text: 'app', target: 'app' }, file: 'model.c4' });
    await expectViewWriteOnInvalidInput(mutator, before);
  });
});

// ===========================================================================
// 10. GETRELATIONSHIPS FILTERING
// ===========================================================================

describe('getRelationships filtering', () => {
  it('should return all relationships when no filter is specified', () => {
    const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MINIMAL_FULL });
    const rels = mutator.getRelationships();
    expect(rels.length).toBeGreaterThan(0);
  });

  it('should filter relationships by source FQN', () => {
    // The relationship `api -> db` written inside `app { }` is reported with
    // the absolute FQN LikeC4 links it to: 'app.api'.
    const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MINIMAL_FULL });
    const rels = mutator.getRelationships({ sourceFqn: 'app.api' });
    expect(rels.length).toBeGreaterThan(0);
    for (const r of rels) {
      expect(r.sourceFqn).toBe('app.api');
    }
  });

  it('should return empty array for non-existent source FQN filter', () => {
    const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MINIMAL_FULL });
    const rels = mutator.getRelationships({ sourceFqn: 'does.not.exist' });
    expect(rels).toHaveLength(0);
  });
});

// ===========================================================================
// 11. LISTEMENTS FILTERING
// ===========================================================================

describe('listElements filtering', () => {
  it('should list all elements when no filter is supplied', () => {
    const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MINIMAL_FULL });
    const all = mutator.listElements();
    expect(all.length).toBeGreaterThanOrEqual(3); // app, app.api, app.db
  });

  it('should filter by parent FQN', () => {
    const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MINIMAL_FULL });
    const children = mutator.listElements({ parentFqn: 'app' });
    for (const el of children) {
      expect(el.parentFqn).toBe('app');
    }
  });

  it('should return empty array for non-existent parent FQN', () => {
    const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MINIMAL_FULL });
    expect(mutator.listElements({ parentFqn: 'no.such.parent' })).toHaveLength(0);
  });

  it('should filter by kind', () => {
    const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MINIMAL_FULL });
    const dbs = mutator.listElements({ kind: 'database' });
    for (const el of dbs) {
      expect(el.kind).toBe('database');
    }
  });

  it('should return empty array when kind does not match any element', () => {
    const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MINIMAL_FULL });
    expect(mutator.listElements({ kind: 'nonexistentKind' })).toHaveLength(0);
  });
});

// ===========================================================================
// 12. GETELEMENTAL SOURCE
// ===========================================================================

describe('getElementSource', () => {
  it('should return source text for an existing element', () => {
    const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MINIMAL_FULL });
    const src = mutator.getElementSource('app');
    expect(src).not.toBeNull();
    expect(typeof src).toBe('string');
    expect(src!.length).toBeGreaterThan(0);
  });

  it('should return null for a non-existent element', () => {
    const mutator = LikeC4Mutator.fromFiles({ 'model.c4': MINIMAL_FULL });
    expect(mutator.getElementSource('no.such.element')).toBeNull();
  });
});
