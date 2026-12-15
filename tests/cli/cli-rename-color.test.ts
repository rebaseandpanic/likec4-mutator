import { describe, expect, it } from 'vitest';
import { runDeploymentWrite as run } from '../helpers/deployment-cli.js';
import { expectPaletteViewContexts, paletteDeclaration, paletteNameCases, paletteNewNameCases } from '../helpers/likec4-model.js';

const command = 'rename-color';
const flags = (newName: string) => ['--name', 'brand', '--new-name', newName];
const mutation = (newName: string) => ({ op: 'renameColor', name: 'brand', newName });

async function rejected(files: Record<string, string>, newName: string, field: string,
  places: readonly { file: string; line: number; column: number; view?: string; project?: string }[], options: string[] = []) {
  const cli = await run(files, { command, flags: flags(newName), output: 'existing' }, options);
  const batch = await run(files, { mutations: [mutation(newName)], output: 'existing' }, options);
  expect(cli.stderr).toContain(field === 'name' ? '--name:' : '--new-name:');
  expect(batch.stderr).toContain(`mutations[0].${field}:`);
  for (const r of [cli, batch]) {
    if ('shared/v.c4' in files) expectPaletteViewContexts(r.stderr);
    expect([r.code, r.stdout, r.files, r.output]).toEqual([1, '', files, { 'sentinel.txt': 'keep' }]);
    for (const { file, line, column, project, view } of places) {
      expect(r.stderr).toContain(`${file}:${line}:${column}`);
      if (project) expect(r.stderr).toContain(`[${project}]`);
      if (view) expect(r.stderr).toContain(`(view ${view})`);
    }
  }
}

describe('rename-color and apply (row 65)', () => {
  it('publishes the same declaration and use with the rename line', async () => {
    const before = { 'a.c4': paletteDeclaration, 'b.c4': 'specification { tag hot { color brand } }\n' };
    const after = { 'a.c4': 'specification { color fresh #abc }\n', 'b.c4': 'specification { tag hot { color fresh } }\n' };
    const cli = await run(before, { command, flags: flags('fresh') });
    const batch = await run(before, { mutations: [mutation('fresh')] });
    const line = "  renameColor: renamed the color 'brand' to 'fresh'\n";
    expect([cli.code, cli.stdout, cli.files]).toEqual([0, line, after]);
    expect([batch.code, batch.stdout, batch.files]).toEqual([0, line + 'Applied 1 mutation(s) successfully\n', after]);
  });

  it.each(paletteNameCases)('reports $label on name', async entry => {
    const bound = 'configs' in entry;
    await rejected({ ...entry.files, ...(bound && entry.configs) }, 'fresh', 'name', entry.places, bound ? ['--project', 'app'] : []);
  });

  it.each(paletteNewNameCases)('reports $newName on newName', async ({ newName, extra, places }) => {
    await rejected({ 'a.c4': paletteDeclaration, 'b.c4': extra }, newName, 'newName', places);
  });

  it('reports a staged syntax failure on newName', async () => {
    await rejected({ 'a.c4': paletteDeclaration + 'model { § }\n' }, 'fresh', 'newName', []);
  });
});
