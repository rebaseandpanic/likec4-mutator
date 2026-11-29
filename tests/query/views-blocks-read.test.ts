/**
 * `views` blocks through the public read `listViewsBlocks` (lc4m-15.32.1
 * US-4, D179; row 8): file and position among the blocks of the file,
 * folder as LikeC4 reads it, the ids of the declared views, and the shared
 * styles, which LikeC4 prepends to the element and dynamic views of the
 * block and not to its deployment views.
 *
 * Expected values come from LikeC4 1.60.0's parse of the same files
 * (`expectViewsBlocksAgreeWithLikeC4`), its linker, the container kind
 * table of the plan (P4) and the input text itself.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { computedViews, expectValidLikeC4, expectViewsBlocksAgreeWithLikeC4, linkedCatalogueReferences } from '../helpers/likec4-model.js';

/** Every `.c4` file of a fixture workspace. */
function readWorkspace(name: string): Record<string, string> {
  const root = join(import.meta.dirname, '..', 'fixtures', name);
  return Object.fromEntries(readdirSync(root).sort().map((file) => [file, readFileSync(join(root, file), 'utf8')]));
}

/** The container kinds of a `views` block in the container kind table (P4, tests-rationale §3). */
const BLOCK_KINDS = ['style', 'globalStyle'];

describe('listViewsBlocks on the styles fixtures (row 8)', () => {
  it.each(['styles-catalog', 'styles-flows'])('%s: every block agrees with LikeC4', async (fixture) => {
    const files = readWorkspace(fixture);
    // FX-P: valid, and every deployment view computes nodes.
    await expectValidLikeC4(files);
    const mutator = LikeC4Mutator.fromFiles(files);
    const computed = await computedViews(files);
    for (const view of mutator.listViews({ type: 'deployment' })) expect(computed[view.id!]?.nodes.length, view.id!).toBeGreaterThan(0);
    const blocks = mutator.listViewsBlocks();
    expect(blocks.length).toBeGreaterThan(1);
    await expectViewsBlocksAgreeWithLikeC4(blocks, files);
  });

  it('covers a block without views, a block with only deployment views, a blank folder and the block kinds', () => {
    const blocks = ['styles-catalog', 'styles-flows'].flatMap((fixture) => LikeC4Mutator.fromFiles(readWorkspace(fixture)).listViewsBlocks());
    const catalog = LikeC4Mutator.fromFiles(readWorkspace('styles-catalog'));
    const types = new Map(catalog.listViews().map((v) => [v.id, v.type]));
    const catalogBlocks = catalog.listViewsBlocks();
    expect(catalogBlocks.some((b) => b.views.length === 0 && b.styles.length > 0), 'a block without views').toBe(true);
    expect(
      catalogBlocks.some((b) => b.views.length > 0 && b.views.every((id) => types.get(id) === 'deployment') && b.styles.length > 0),
      'a block with only deployment views',
    ).toBe(true);
    // Blank folders (`''`, whitespace) read as none.
    const source = (fixture: string, file: string) => readWorkspace(fixture)[file]!;
    expect(source('styles-catalog', 'views.c4')).toContain("views '' {");
    expect(source('styles-flows', 'platform.c4')).toContain("views '   ' {");
    expect(blocks.filter((b) => b.folder !== undefined).every((b) => b.folder!.trim() !== '')).toBe(true);
    expect([...new Set(blocks.flatMap((b) => b.styles.map((s) => s.kind)))].sort()).toEqual([...BLOCK_KINDS].sort());
  });
});

const SPEC = `specification {
  element e
  tag t
  deploymentNode zone
}
model {
  a = e {
    b = e
  }
  c = e
}
deployment {
  zone z {
    ai = instanceOf a
  }
}
`;

/** Three files, two blocks each. */
const THREE: Record<string, string> = {
  'a.c4': `${SPEC}views 'Team A' {
  style element.kind = e, a.* {
    color red
    sizing fixed
    notation 'Team'
  }
  view v1 {
    include *
  }
  dynamic view d0 {
    include a
  }
}
views {
  global style gs
  view v2 {
    include *
  }
}
`,
  'b.c4': `global {
  style gs * {
    opacity 50%
  }
}
views '   ' {
  dynamic view d1 {
    include a
  }
}
views 'Ops' {
  style * {
    color green
  }
  deployment view dv {
    include z.ai
  }
}
`,
  'c.c4': `views 'Empty' {
  style a._, element.tag != #t, a.** {
    border dotted
  }
  style z {
    color amber
  }
}
views {
}
`,
};

describe('listViewsBlocks on three files (row 8)', () => {
  it('Existing shared rule retains sizing', async () => {
    await expectValidLikeC4(THREE);
    const blocks = LikeC4Mutator.fromFiles(THREE).listViewsBlocks();
    expect(blocks.map((b) => [b.file, b.index, b.folder, b.views, b.styles.map((s) => [s.kind, s.path])])).toEqual([
      ['a.c4', 0, 'Team A', ['v1', 'd0'], [['style', [0]]]],
      ['a.c4', 1, undefined, ['v2'], [['globalStyle', [0]]]],
      ['b.c4', 0, undefined, ['d1'], []],
      ['b.c4', 1, 'Ops', ['dv'], [['style', [0]]]],
      ['c.c4', 0, 'Empty', [], [['style', [0]], ['style', [1]]]],
      ['c.c4', 1, undefined, [], []],
    ]);
    expect(blocks[0]?.styles[0]?.style?.sizing).toBe('fixed');
    await expectViewsBlocksAgreeWithLikeC4(blocks, THREE);
  });

  it('resolves shared-style references in the global scope, as LikeC4 links them', async () => {
    const blocks = LikeC4Mutator.fromFiles(THREE).listViewsBlocks();
    const linked = await linkedCatalogueReferences(THREE, { globalReferences: true });
    const at = (file: string, text: string) => linked.find((r) => r.file === file && r.text === text)!.target;
    expect(blocks[1]!.styles[0]!.global).toEqual({ text: 'gs', target: { type: 'style', name: 'gs' } });
    expect(at('a.c4', 'gs')).toEqual({ global: { namespace: 'style', name: 'gs' } });
    const deploymentTarget = blocks[4]!.styles[1]!.targets![0]!;
    expect(deploymentTarget.expression).toEqual({ type: 'element', ref: { text: 'z', target: { deployment: 'z' } } });
    expect(at('c.c4', 'z')).toEqual({ deployment: 'z' });
  });

  it('filters by file', () => {
    const mutator = LikeC4Mutator.fromFiles(THREE);
    expect(mutator.listViewsBlocks({ file: 'b.c4' })).toEqual(mutator.listViewsBlocks().filter((b) => b.file === 'b.c4'));
    expect(mutator.listViewsBlocks({ file: 'b.c4' })).toHaveLength(2);
    expect(mutator.listViewsBlocks({ file: 'missing.c4' })).toEqual([]);
  });
});
