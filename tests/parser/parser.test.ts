import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { GrammarUtils } from 'langium';
import { C4Parser, LikeC4Mutator } from '../../src/index.js';

const parser = new C4Parser();

function readFixture(dir: string, file: string): string {
  return readFileSync(resolve(import.meta.dirname, '..', 'fixtures', dir, file), 'utf-8');
}

describe('C4Parser', () => {
  it('should parse minimal specification', () => {
    const doc = parser.parse(`
specification {
  element component
}
`);
    expect(doc.errors).toHaveLength(0);
    expect(doc.ast.$type).toBe('LikeC4Grammar');
    expect(doc.ast.specifications).toHaveLength(1);
  });

  it('should parse element with properties', () => {
    const doc = parser.parse(`
specification {
  element service
}
model {
  myService = service 'My Service' {
    description 'A test service'
    technology 'TypeScript'
  }
}
`);
    expect(doc.errors).toHaveLength(0);
    expect(doc.ast.models).toHaveLength(1);
    const model = doc.ast.models[0];
    expect(model.elements.length).toBeGreaterThan(0);
  });

  it('should parse relationships', () => {
    const doc = parser.parse(`
specification {
  element service
  element database
}
model {
  api = service 'API' {
    db = database 'Database'
  }
  api -> api.db 'reads from'
}
`);
    expect(doc.errors).toHaveLength(0);
  });

  it('should parse views', () => {
    const doc = parser.parse(`
specification {
  element system
}
model {
  app = system 'App'
}
views {
  view index {
    include *
  }
}
`);
    expect(doc.errors).toHaveLength(0);
    expect(doc.ast.views).toHaveLength(1);
  });

  it('should preserve CST positions and fullText', () => {
    const source = `specification {
  element component
}`;
    const doc = parser.parse(source);
    expect(doc.fullText).toBe(source);
    expect(doc.cst).toBeDefined();
    expect(typeof doc.cst.offset).toBe('number');
    expect(typeof doc.cst.end).toBe('number');
  });

  it('should return errors for invalid syntax', () => {
    const doc = parser.parse(`specification { invalid syntax here`);
    expect(doc.errors.length).toBeGreaterThan(0);
  });

  it.each([
    { source: 'specification {\n  element service\n}', firstOffset: 0, secondOffset: 18, form: 'unsigned' },
    { source: '\uFEFFspecification {\n  element service\n}', firstOffset: 1, secondOffset: 19, form: 'signed' },
  ])('keeps original source text and syntax coordinates ($form)', ({ source, firstOffset, secondOffset }) => {
    const doc = parser.parse(source);
    expect(doc.errors).toEqual([]);
    expect(doc.fullText).toBe(source);
    const block = doc.ast.specifications[0];
    expect(GrammarUtils.findNodeForKeyword(block.$cstNode, 'specification')).toMatchObject({
      offset: firstOffset, range: { start: { line: 0, character: firstOffset } },
    });
    expect(GrammarUtils.findNodeForKeyword(block.elements[0].$cstNode, 'element')).toMatchObject({
      offset: secondOffset, range: { start: { line: 1, character: 2 } },
    });
    expect(LikeC4Mutator.fromFiles({ 'model.c4': source }).validate()).toEqual([]);
  });

  it.each([
    { source: '\uFEFF\uFEFFspecification {}', offset: 1, line: 1, column: 2, form: 'second signature' },
    { source: '\uFEFF\x60specification {}', offset: 1, line: 1, column: 2, form: 'first-line invalid character' },
    { source: '\uFEFFspecification {\n  \uFEFFelement service\n}', offset: 19, line: 2, column: 3, form: 'later U+FEFF' },
  ])('reports the original syntax position ($form)', ({ source, offset, line, column }) => {
    expect(parser.parse(source).errors).toEqual([
      expect.objectContaining({ offset, line, column, length: 1 }),
    ]);
  });

  it('preserves U+FEFF inside a quoted literal', () => {
    const source = "\uFEFFspecification { element service }\nmodel { api = service 'A\uFEFFPI' }";
    const mutator = LikeC4Mutator.fromFiles({ 'model.c4': source });
    expect(mutator.validate()).toEqual([]);
    expect(mutator.getElement('api')?.title).toBe('A\uFEFFPI');
  });

  it('should parse comments without errors', () => {
    const doc = parser.parse(`
// Line comment
specification {
  /* Block comment */
  element component
}
`);
    expect(doc.errors).toHaveLength(0);
  });

  it('should parse deployment', () => {
    const doc = parser.parse(`
specification {
  element service
  deploymentNode environment
  deploymentNode kubernetes
}
model {
  api = service 'API'
}
deployment {
  prod = environment 'Production' {
    k8s = kubernetes 'K8s' {
      instanceOf api
    }
  }
}
`);
    expect(doc.errors).toHaveLength(0);
    expect(doc.ast.deployments).toHaveLength(1);
  });

  it('should parse tags', () => {
    const doc = parser.parse(`
specification {
  element service
  tag deprecated
}
model {
  old = service 'Old Service' {
    #deprecated
  }
}
`);
    expect(doc.errors).toHaveLength(0);
  });

  describe('fixture files', () => {
    it('should parse minimal/model.c4', () => {
      const source = readFixture('minimal', 'model.c4');
      const doc = parser.parse(source);
      if (doc.errors.length > 0) {
        console.log('Parse errors:', JSON.stringify(doc.errors, null, 2));
      }
      expect(doc.errors).toHaveLength(0);
    });

    it('should parse minimal-split/spec.c4', () => {
      const source = readFixture('minimal-split', 'spec.c4');
      const doc = parser.parse(source);
      expect(doc.errors).toHaveLength(0);
    });

    it('should parse cloud-system/spec.c4', () => {
      const source = readFixture('cloud-system', 'spec.c4');
      const doc = parser.parse(source);
      expect(doc.errors).toHaveLength(0);
    });

    it('should parse cloud-system/model.c4', () => {
      const source = readFixture('cloud-system', 'model.c4');
      const doc = parser.parse(source);
      expect(doc.errors).toHaveLength(0);
    });

    it('should parse boutique/spec.c4', () => {
      const source = readFixture('boutique', 'spec.c4');
      const doc = parser.parse(source);
      expect(doc.errors).toHaveLength(0);
    });

    it('should parse boutique/model.c4', () => {
      const source = readFixture('boutique', 'model.c4');
      const doc = parser.parse(source);
      expect(doc.errors).toHaveLength(0);
    });
  });
});
