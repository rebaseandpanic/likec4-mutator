import { execSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const PROJECT_ROOT = resolve(import.meta.dirname, '..', '..');
const FIXTURE_DIR = resolve(import.meta.dirname, '..', 'fixtures', 'minimal');

it('passes a list-blocks JSON address to a standalone write (row 12)', { timeout: 90_000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'lc4m-blocks-'));
  const run = (command: string, ...args: string[]) => spawnSync('npx', ['tsx', 'src/cli.ts', command, '--dir', dir, ...args], {
    cwd: PROJECT_ROOT, encoding: 'utf-8', timeout: 30_000,
  });
  try {
    const file = 'chosen.c4';
    const empty = 'specification {\n}\n';
    const prefix = 'model {}\n' + empty;
    writeFileSync(join(dir, file), prefix + empty);
    writeFileSync(join(dir, 'other.c4'), empty);
    const list = run('list-blocks', '--type', 'specification', '--file', file, '--json');
    expect(list.status, list.stderr).toBe(0);
    const blocks = JSON.parse(list.stdout);
    expect(blocks).toMatchObject([{ type: 'specification', file, index: 0 }, { type: 'specification', file, index: 1 }]);
    const { file: destination, index } = blocks[1];
    const write = run('add-tag', '--name', 'fresh', '--block', JSON.stringify({ file: destination, index }));
    expect(write.status, write.stderr).toBe(0);
    expect(readFileSync(join(dir, file), 'utf-8')).toBe(prefix + 'specification {\n  tag fresh\n}\n');
    expect(readFileSync(join(dir, 'other.c4'), 'utf-8')).toBe(empty);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function runCli(args: string): string {
  return execSync(`npx tsx src/cli.ts ${args}`, {
    cwd: PROJECT_ROOT,
    encoding: 'utf-8',
    timeout: 15000,
  });
}

// ---------------------------------------------------------------------------
// update-element standalone command
// ---------------------------------------------------------------------------

describe('CLI update-element', () => {
  it('should update element description via standalone command', () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'likec4-mutator-test-'));
    const stdout = runCli(
      `update-element --dir ${FIXTURE_DIR} --fqn app.api --description 'Updated via CLI' --output ${tmpDir}`,
    );

    expect(stdout).toContain('updated successfully');
    const content = readFileSync(join(tmpDir, 'model.c4'), 'utf-8');
    expect(content).toContain('Updated via CLI');
  });

  it('should update element title via standalone command', () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'likec4-mutator-test-'));
    runCli(
      `update-element --dir ${FIXTURE_DIR} --fqn app --title 'Renamed App' --output ${tmpDir}`,
    );

    const content = readFileSync(join(tmpDir, 'model.c4'), 'utf-8');
    expect(content).toContain('Renamed App');
  });

  it('should update element technology via standalone command', () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'likec4-mutator-test-'));
    runCli(
      `update-element --dir ${FIXTURE_DIR} --fqn app.api --technology Go --output ${tmpDir}`,
    );

    const content = readFileSync(join(tmpDir, 'model.c4'), 'utf-8');
    expect(content).toContain('Go');
  });

  it('should update element summary via standalone command', () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'likec4-mutator-test-'));
    runCli(
      `update-element --dir ${FIXTURE_DIR} --fqn app.api --summary 'Quick overview' --output ${tmpDir}`,
    );

    const content = readFileSync(join(tmpDir, 'model.c4'), 'utf-8');
    expect(content).toContain('Quick overview');
  });

  it('should add tags to element via standalone command', () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'likec4-mutator-test-'));
    runCli(
      `update-element --dir ${FIXTURE_DIR} --fqn app.api --tags deprecated,legacy --output ${tmpDir}`,
    );

    const content = readFileSync(join(tmpDir, 'model.c4'), 'utf-8');
    expect(content).toContain('#deprecated');
    expect(content).toContain('#legacy');
  });

  it('should exit with error when element FQN does not exist', () => {
    expect(() =>
      runCli(`update-element --dir ${FIXTURE_DIR} --fqn does.not.exist --title 'X'`),
    ).toThrow();
  });
});

// ---------------------------------------------------------------------------
// remove-element standalone command
// ---------------------------------------------------------------------------

describe('CLI remove-element', () => {
  it('should remove an element via standalone command and verify it is absent', () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'likec4-mutator-test-'));
    // Copy fixture so we don't modify the original
    const originalContent = readFileSync(resolve(FIXTURE_DIR, 'model.c4'), 'utf-8');
    writeFileSync(join(tmpDir, 'model.c4'), originalContent, 'utf-8');

    const outDir = join(tmpDir, 'out');
    const stdout = runCli(
      `remove-element --dir ${tmpDir} --fqn app.db --output ${outDir}`,
    );

    expect(stdout).toContain("Removed element 'app.db'");
    const content = readFileSync(join(outDir, 'model.c4'), 'utf-8');
    expect(content).not.toContain("db = database 'PostgreSQL'");
    // Other elements must remain
    expect(content).toContain('api = service');
  });

  it('should exit with error when element FQN does not exist', () => {
    expect(() =>
      runCli(`remove-element --dir ${FIXTURE_DIR} --fqn does.not.exist`),
    ).toThrow();
  });
});

// ---------------------------------------------------------------------------
// remove-relationship standalone command
// ---------------------------------------------------------------------------

describe('CLI remove-relationship', () => {
  it('should remove a relationship via standalone command and verify it is absent', () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'likec4-mutator-test-'));
    const originalContent = readFileSync(resolve(FIXTURE_DIR, 'model.c4'), 'utf-8');
    writeFileSync(join(tmpDir, 'model.c4'), originalContent, 'utf-8');

    const outDir = join(tmpDir, 'out');
    const stdout = runCli(
      `remove-relationship --dir ${tmpDir} --source api --target db --output ${outDir}`,
    );

    expect(stdout).toContain('removed successfully');
    const content = readFileSync(join(outDir, 'model.c4'), 'utf-8');
    expect(content).not.toContain('api -> db');
  });

  it('should exit with error when relationship does not exist', () => {
    expect(() =>
      runCli(`remove-relationship --dir ${FIXTURE_DIR} --source ghost --target phantom`),
    ).toThrow();
  });
});

// ---------------------------------------------------------------------------
// add-element with --summary and --tags flags (Task 2)
// ---------------------------------------------------------------------------

describe('CLI add-element with --summary and --tags', () => {
  it('should pass --summary flag through to the generated DSL', () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'likec4-mutator-test-'));
    runCli(
      `add-element --dir ${FIXTURE_DIR} --parent app --kind service --id summarySvc --title 'Summary Service' --summary 'Quick overview text' --output ${tmpDir}`,
    );

    const content = readFileSync(join(tmpDir, 'model.c4'), 'utf-8');
    expect(content).toContain("summary 'Quick overview text'");
  });

  it('should pass --tags flag (comma-separated) through to the generated DSL', () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'likec4-mutator-test-'));
    runCli(
      `add-element --dir ${FIXTURE_DIR} --parent app --kind service --id taggedSvc --title 'Tagged Service' --tags internal,backend --output ${tmpDir}`,
    );

    const content = readFileSync(join(tmpDir, 'model.c4'), 'utf-8');
    expect(content).toContain('#internal');
    expect(content).toContain('#backend');
  });

  it('should pass both --summary and --tags together', () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'likec4-mutator-test-'));
    runCli(
      `add-element --dir ${FIXTURE_DIR} --parent app --kind service --id fullSvc --title 'Full Service' --summary 'A summary' --tags critical,monitored --output ${tmpDir}`,
    );

    const content = readFileSync(join(tmpDir, 'model.c4'), 'utf-8');
    expect(content).toContain("summary 'A summary'");
    expect(content).toContain('#critical');
    expect(content).toContain('#monitored');
  });

  it('should handle a single tag without a comma', () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'likec4-mutator-test-'));
    runCli(
      `add-element --dir ${FIXTURE_DIR} --parent app --kind service --id singleTagSvc --title 'Single Tag' --tags internal --output ${tmpDir}`,
    );

    const content = readFileSync(join(tmpDir, 'model.c4'), 'utf-8');
    expect(content).toContain('#internal');
  });
});

describe('CLI commands reject values LikeC4 would not accept', () => {
  it.each([
    ['add-element', `--parent app --kind service --id 1api --title 'X'`, '--id'],
    ['add-element', `--parent app --kind 'service x' --id ok --title 'X'`, '--kind'],
    ['add-element', `--parent app --kind service --id api --title 'X'`, '--id'],
    ['add-relationship', `--source 'app.api {' --target app.db`, '--source'],
    // apply's path mutations[0].tags[1] with the flag in place of mutations[0].tags (lc4m-15.31 row 17)
    ['update-element', `--fqn app.api --tags 'deprecated,not ok'`, '--tags[1]'],
    ['update-element', `--fqn app.api --tags 'deprecated,undeclared'`, '--tags[1]'],
  ])('%s %s exits with code 1 naming %s and writes nothing', (command, args, option) => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'likec4-mutator-test-'));
    writeFileSync(join(tmpDir, 'model.c4'), readFileSync(join(FIXTURE_DIR, 'model.c4'), 'utf-8'), 'utf-8');
    const before = readFileSync(join(tmpDir, 'model.c4'), 'utf-8');
    let stderr = '';
    let status = 0;
    try {
      runCli(`${command} --dir ${tmpDir} ${args}`);
    } catch (err) {
      const failure = err as { status: number; stderr: string };
      status = failure.status;
      stderr = failure.stderr;
    }
    expect(status).toBe(1);
    expect(stderr).toContain(`${option}:`);
    expect(readFileSync(join(tmpDir, 'model.c4'), 'utf-8')).toBe(before);
  });
});

// ---------------------------------------------------------------------------
// remove-element and the reference policy (lc4m-15.30 row 76, D84)
// ---------------------------------------------------------------------------

describe('CLI remove-element applies the reference policy', () => {
  it('exits 1 and writes nothing when a view rule refers to the element', () => {
    const model = `specification {
  element system
}
model {
  app = system
  other = system
}
views {
  view v {
    include app, other
  }
}
`;
    const dir = mkdtempSync(join(tmpdir(), 'likec4-mutator-test-'));
    const out = mkdtempSync(join(tmpdir(), 'likec4-mutator-test-out-'));
    writeFileSync(join(dir, 'model.c4'), model, 'utf-8');
    const result = spawnSync('npx', ['tsx', 'src/cli.ts', 'remove-element', '--dir', dir, '--fqn', 'app', '--output', out], {
      cwd: PROJECT_ROOT,
      encoding: 'utf-8',
      timeout: 30000,
    });
    expect(result.status).toBe(1);
    expect(readFileSync(join(dir, 'model.c4'), 'utf-8')).toBe(model);
    expect(readdirSync(out)).toEqual([]);
  });
});
