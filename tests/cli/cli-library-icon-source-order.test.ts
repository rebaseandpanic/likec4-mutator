import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { buildProgram } from '../../src/cli/program.js';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function sandbox(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'likec4-icons-'));
  roots.push(root);
  const input = join(root, 'input');
  const output = join(root, 'output');
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(dirname(join(input, file)), { recursive: true });
    writeFileSync(join(input, file), content);
  }
  async function run(command: string, ...args: string[]) {
    let stdout = '';
    let stderr = '';
    const program = buildProgram({ stdout: { write: text => stdout += text }, stderr: { write: text => stderr += text } });
    const code = await program.run([command, '--dir', input, '--project', 'app', ...args]);
    return { code, stdout, stderr };
  }
  function apply(mutations: object[], separate = false) {
    const batch = join(root, 'batch.json');
    writeFileSync(batch, JSON.stringify({ mutations }));
    return run('apply', '--mutations', batch, ...(separate ? ['--output', output] : ['--in-place']));
  }
  return { input, output, run, apply };
}

function tree(dir: string) {
  const files: Record<string, string> = {};
  for (const path of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!path.isFile()) continue;
    const full = join(path.parentPath, path.name);
    files[full.slice(dir.length + 1).split(sep).join('/')] = readFileSync(full, 'utf8');
  }
  return files;
}

const config = { 'app/likec4.config.json': '{name:"app"}' };
const literal = 'app/a\\a.c4';

it.skipIf(sep === '\\').each([
  { first: 'app/a/z.c4', name: 'tech:order-dup' },
  { first: 'app/a/a.c4', name: 'tech:order-pair' },
])('I07 CLI reports both physical files starting with $first', async ({ first, name }) => {
  const library = `likec4lib { icons { ${name} } }\n`;
  const { run } = sandbox({
    ...config,
    [first]: library + `model { a = service { icon ${name} } }`,
    [literal]: library + `model { b = service { icon ${name} } }`,
  });
  const icons = await run('list-library-icons', '--kind', 'custom', '--json');
  const uses = await run('list-library-icon-uses', '--json');
  expect([icons.code, uses.code]).toEqual([0, 0]);
  expect(JSON.parse(icons.stdout)).toMatchObject([
    { file: first, address: { file: first } }, { file: literal, address: { file: literal } },
  ]);
  const target = { kind: 'custom', name, file: first };
  expect(JSON.parse(uses.stdout)).toMatchObject([{ file: first, target }, { file: literal, target }]);
});

it('I07 CLI keeps the first block kind first within each file', async () => {
  const { run } = sandbox({
    ...config,
    'app/m.c4': `model { a = service { icon tech:one } }
deployment { zone b { style { icon tech:two } } }
model { c = service { icon tech:three } }`,
    'app/d.c4': `deployment { zone x { style { icon tech:four } } }
model { y = service { icon tech:five } }
deployment { zone z { style { icon tech:six } } }`,
  });
  const uses = await run('list-library-icon-uses', '--json');
  expect(uses.code).toBe(0);
  expect(JSON.parse(uses.stdout).map((use: { name: string }) => use.name))
    .toEqual(['tech:four', 'tech:six', 'tech:five', 'tech:one', 'tech:three', 'tech:two']);
});

it.skipIf(sep === '\\').each(['apply', 'remove-library-icon'])('I08 %s protects the first declaration only', async command => {
  const library = 'likec4lib { icons { tech:order-dup } }\n';
  const files = {
    ...config, [literal]: library, 'app/a/z.c4': library,
    'app/model.c4': 'model { a = service { icon tech:order-dup } }\n',
  };
  const { run, apply, input, output } = sandbox(files);
  const remove = (file: string, separate: boolean) => command === 'apply'
    ? apply([{ op: 'removeLibraryIcon', name: 'tech:order-dup', file }], separate)
    : run(command, '--name', 'tech:order-dup', '--file', file, ...(separate ? ['--output', output] : []));
  for (const separate of [false, true]) {
    const result = await remove('app/a/z.c4', separate);
    expect([result.code, result.stdout]).toEqual([1, '']);
    expect(result.stderr).toContain(command === 'apply' ? 'mutations[0].name:' : '--name:');
    expect(result.stderr).toContain('  [app] app/model.c4:1:28');
    expect(tree(input)).toEqual(files);
    expect(existsSync(output)).toBe(false);
  }
  expect((await remove(literal, false)).code).toBe(0);
  expect(tree(input)).toEqual({ ...files, [literal]: '' });
});
