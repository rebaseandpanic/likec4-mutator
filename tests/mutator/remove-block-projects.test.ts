import { describe, expect, it } from 'vitest';
import { InvalidWriteError, LikeC4Mutator, LikeC4Workspace, ReferencedRemovalError } from '../../src/index.js';
import { linkedCatalogueReferences } from '../helpers/likec4-model.js';

const file = 'provider/m.c4';
const first = { file, index: 0 };
const foreign = 'consumer/c.c4';
const shared = 'shared/s.c4';
const spec = 'specification { element service }\n';
const declaration = 'model { app = service }\n';
const imported = "import app from 'provider'\n";
const plain = { [file]: spec + declaration };
const configs = { 'provider/.likec4rc': '{name:"provider"}' };
const consumerConfigs = { ...configs, 'consumer/.likec4rc': '{name:"consumer"}' };

async function bind(files: Record<string, string>, projects: Record<string, string> = consumerConfigs) {
  return (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: projects })).bind('provider');
}

function denied(m: LikeC4Mutator, address = first) {
  const before = m.serialize();
  const blocks = m.listBlocks();
  try {
    m.removeBlock('model', address);
    throw new Error('expected a refusal');
  } catch (error) {
    expect(error).toBeInstanceOf(InvalidWriteError);
    expect(error).toHaveProperty('field', 'block');
    expect(m.serialize()).toEqual(before);
    expect(m.listBlocks()).toEqual(blocks);
    return error as InvalidWriteError;
  }
}

describe('provider and consumer dependencies (row 24)', () => {
  const item = { file: foreign, line: 1, column: 8, role: 'import-item', project: 'consumer', cascadable: false };
  it.each([false, true])('lists the consumer import even when the provider name is duplicated (%s)', async duplicate => {
    const files = { [file]: spec + declaration + (duplicate ? declaration : ''), [foreign]: imported };
    const failure = denied(await bind(files));
    expect(failure).toBeInstanceOf(ReferencedRemovalError);
    expect(failure).toHaveProperty('references', [item]);
    expect(failure.detail).toContain('[consumer] import-item at consumer/c.c4:1:8');
  });

  it('retains one place per project sharing an import', async () => {
    const files = { ...plain, [foreign]: 'views {}', [shared]: imported, 'guest/g.c4': 'views {}' };
    const m = await bind(files, { ...configs,
      'consumer/.likec4rc': '{name:"consumer",include:{paths:["../shared"]}}',
      'guest/.likec4rc': '{name:"guest",include:{paths:["../shared"]}}',
    });
    const failure = denied(m) as ReferencedRemovalError;
    expect(failure.references).toHaveLength(2);
    expect(failure.references).toEqual(expect.arrayContaining([
      { ...item, file: shared }, { ...item, file: shared, project: 'guest' },
    ]));
  });

  it('allows an import from an unrelated provider', async () => {
    const files = { ...plain, [foreign]: "import app from 'other'\n", 'other/o.c4': spec + declaration };
    const bound = await bind(files, { ...consumerConfigs, 'other/.likec4rc': '{name:"other"}' });
    bound.removeBlock('model', first);
    expect(bound.serialize()).toEqual({ ...files, [file]: spec });
  });

  const flatImport = { file: foreign, line: 1, column: 8, role: 'global-or-import', cascadable: false };
  it.each([
    ['root', declaration, imported, [flatImport]],
    ['nested', 'model { host = service { app = service } }\n', imported, [flatImport]],
    ['root and relationship', declaration, imported + 'model { b = service b -> app }', [
      flatImport, { file: foreign, line: 2, column: 26, role: 'relationship-endpoint', cascadable: false },
    ]],
  ] as const)('protects flat imports by exact name and reports every site (%s)', (_, model, source, expected) => {
    const failure = denied(LikeC4Mutator.fromFiles({ [file]: spec + model, [foreign]: source }));
    expect(failure).toBeInstanceOf(ReferencedRemovalError);
    expect((failure as ReferencedRemovalError).references).toEqual(expected);
  });

  it('keeps a longer import name while removing the flat model block', () => {
    const source = "import application from 'provider'\n";
    const flat = LikeC4Mutator.fromFiles({ ...plain, [foreign]: source });
    expect(flat.removeBlock('model', first)).toEqual({ changedFiles: [file] });
    expect(flat.serialize()).toEqual({ [file]: spec, [foreign]: source });
  });

  it('reports syntax damage in the consumer', async () => {
    const failure = denied(await bind({ ...plain, [foreign]: 'views {' }));
    expect(failure).toBeInstanceOf(ReferencedRemovalError);
    expect(failure).toHaveProperty('references', expect.arrayContaining([
      expect.objectContaining({ role: 'syntax-diagnostic', project: 'consumer', file: foreign, cascadable: false }),
    ]));
  });
});

describe('strict survivors (row 25)', () => {
  const removed = 'model { extend app { left = service { worker = service } } }\n';
  const kept = 'model { app = service { right = service { worker = service } } }\n';
  const uses = 'model {\n  client = service\n  client -> app.worker\n  client -> app.worker\n}\n';

  it.each(['default', 'provider', 'consumer'])('reports both original ranges in %s', async project => {
    const from = project === 'consumer' ? foreign : file;
    const files = project === 'consumer'
      ? { [file]: spec + removed + kept, [foreign]: imported + spec + uses }
      : { [file]: spec + removed + kept + uses };
    const m = project === 'default' ? LikeC4Mutator.fromFiles(files) : await bind(files, project === 'consumer' ? consumerConfigs : configs);
    const error = denied(m);
    expect(error.constructor).toBe(InvalidWriteError);
    const source = files[from]!;
    const line = project === 'consumer' ? 5 : 6;
    const at = (line: number, offset: number) => ({ project, file: from, line, column: 13, construct: 'project-reference',
      range: { offset, end: offset + 10, line: line - 1, column: 12 } });
    expect(error.related).toEqual([at(line, source.indexOf('app.worker')), at(line + 1, source.lastIndexOf('app.worker'))]);
    const prefix = project === 'consumer' ? '[consumer] ' : '';
    expect(error.detail).toContain(prefix + from + ':' + line + ':13');
    expect(error.detail).toContain(prefix + from + ':' + (line + 1) + ':13');
  });

  it('rejects a short name changing between two surviving declarations', async () => {
    const left = 'model { left = service { worker = service } }\n';
    const right = 'model { right = service { worker = service } }\n';
    const edges = 'model {\n  a = service\n  a -> worker\n}\n';
    const files = { [file]: spec + left + right + edges, 'root.c4': 'model { worker = service }\n' };
    const after = { ...files, [file]: spec + right + edges };
    const target = async (sources: typeof files) => (await linkedCatalogueReferences(sources)).find(r => r.text === 'worker')?.target;
    expect(await target(files)).toEqual({ model: 'worker' });
    expect(await target(after)).toEqual({ model: 'right.worker' });
    const error = denied(LikeC4Mutator.fromFiles(files));
    expect(error.constructor).toBe(InvalidWriteError);
    const offset = files[file].lastIndexOf('worker');
    expect(error.related).toEqual([{ project: 'default', file, line: 6, column: 8, construct: 'project-reference',
      range: { offset, end: offset + 6, line: 5, column: 7 } }]);
  });

  it('accepts stable explicit paths in the consumer', async () => {
    const files = { [file]: spec + removed + kept, [foreign]: imported + spec + uses.replaceAll('app.worker', 'app.right.worker') };
    const m = await bind(files);
    m.removeBlock('model', first);
    expect(m.serialize()).toEqual({ ...files, [file]: spec + kept });
  });
});
