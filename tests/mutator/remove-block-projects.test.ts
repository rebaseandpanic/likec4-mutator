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

  it.each([
    ['views {', 8],
    ['}   ', 1],
  ] as const)('reports only the original syntax position in the consumer (%j)', async (source, column) => {
    const failure = denied(await bind({ ...plain, [foreign]: source }));
    expect(failure).toBeInstanceOf(ReferencedRemovalError);
    expect(failure).toHaveProperty('references', [
      { role: 'syntax-diagnostic', project: 'consumer', file: foreign, line: 1, column, cascadable: false },
    ]);
  });

  it('locates unrecovered text inside the consumer’s own global definition', async () => {
    const source = 'global { style tint * {\n  color red\n  app\n} }\n';
    const error = denied(await bind({ ...plain, [foreign]: source })) as ReferencedRemovalError;
    expect(error.references).toContainEqual({ file: foreign, project: 'consumer', role: 'unrecovered',
      line: 3, column: 3, cascadable: false, global: { type: 'style', name: 'tint' } });
  });

  it('does not match a flat import against duplicated deployment nodes', () => {
    const node = 'deployment { zone app }\n';
    const files = { [file]: node + node, [foreign]: imported };
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.removeBlock('deployment', first)).toEqual({ changedFiles: [file] });
    expect(m.serialize()).toEqual({ ...files, [file]: node });
  });

  it('keeps a homonymous consumer extension independent of the provider cut', async () => {
    const source = spec + 'specification { tag active }\nmodel { app = service b = service app -> b extend app -> b { #active } }\n';
    const m = await bind({ ...plain, [foreign]: source });
    m.removeBlock('model', first);
    expect(m.serialize()).toEqual({ [file]: spec, [foreign]: source });
  });
});

describe('strict survivors (row 25)', () => {
  const removed = 'model { extend app { left = service { worker = service } } }\n';
  const kept = 'model { app = service { right = service { worker = service } } }\n';
  const uses = 'model {\n  client = service\n  client -> app.worker\n  client -> app.worker\n}\n';

  it.each(['default', 'provider', 'consumer', 'shared'])('reports both original ranges in %s', async scope => {
    const project = scope === 'shared' ? 'provider' : scope;
    const from = scope === 'shared' ? shared : project === 'consumer' ? foreign : file;
    const files: Record<string, string> = scope === 'shared' ? { [file]: spec + removed + kept, [shared]: uses } : project === 'consumer'
      ? { [file]: spec + removed + kept, [foreign]: imported + spec + uses }
      : { [file]: spec + removed + kept + uses };
    const projects = scope === 'shared' ? { 'provider/.likec4rc': '{name:"provider",include:{paths:["../shared"]}}' }
      : project === 'consumer' ? consumerConfigs : configs;
    const m = project === 'default' ? LikeC4Mutator.fromFiles(files) : await bind(files, projects);
    const error = denied(m);
    expect(error.constructor).toBe(InvalidWriteError);
    const source = files[from]!;
    const line = scope === 'shared' ? 3 : project === 'consumer' ? 5 : 6;
    const at = (line: number, offset: number) => ({ project, file: from, line, column: 13, construct: 'project-reference',
      range: { offset, end: offset + 10, line: line - 1, column: 12 } });
    expect(error.related).toEqual([at(line, source.indexOf('app.worker')), at(line + 1, source.lastIndexOf('app.worker'))]);
    const prefix = project === 'consumer' ? '[consumer] ' : '';
    const sites = [...error.detail.matchAll(/(?:\[[^\]]+\] )?[\w./-]+\.c4:\d+:\d+/g)].map(match => match[0]);
    expect(sites).toEqual([prefix + from + ':' + line + ':13', prefix + from + ':' + (line + 1) + ':13']);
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
    expect(error.detail).toContain(file + ':6:8');
    expect(error.related).toEqual([{ project: 'default', file, line: 6, column: 8, construct: 'project-reference',
      range: { offset, end: offset + 6, line: 5, column: 7 } }]);
  });

  it('reports the original path when the new short-name target lacks its child', async () => {
    const left = 'model { left = service { worker = service } }\n';
    const right = 'model { right = service { worker = service } }\n';
    const edges = 'model {\n  a = service\n  a -> worker.child\n}\n';
    const files = { [file]: spec + left + right + edges, 'root.c4': 'model { worker = service { child = service } }\n' };
    const after = { ...files, [file]: spec + right + edges };
    const target = async (sources: typeof files) => (await linkedCatalogueReferences(sources)).find(r => r.text === 'worker.child')?.target;
    expect(await target(files)).toEqual({ model: 'worker.child' });
    expect(await target(after)).toBeNull();
    const error = denied(LikeC4Mutator.fromFiles(files));
    expect(error.constructor).toBe(InvalidWriteError);
    const offset = files[file].indexOf('worker.child');
    expect(error.related).toEqual([{ project: 'default', file, line: 6, column: 8, construct: 'project-reference',
      range: { offset, end: offset + 12, line: 5, column: 7 } }]);
    expect(error.detail).toContain(file + ':6:8');
  });

  it('accepts stable explicit paths in the consumer', async () => {
    const files = { [file]: spec + removed + kept, [foreign]: imported + spec + uses.replaceAll('app.worker', 'app.right.worker') };
    const m = await bind(files);
    m.removeBlock('model', first);
    expect(m.serialize()).toEqual({ ...files, [file]: spec + kept });
  });
});
