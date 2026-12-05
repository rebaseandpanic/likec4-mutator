import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** `a -> ghost` on line 4; `ghost` starts at the 1-based column 8. */
export const GHOST = 'specification { element service }\nmodel {\n  a = service\n  a -> ghost\n}\n';

/** The nested-actor sequence sample: LikeC4 writes a warning with `console.error`; no error. */
export const NESTED_ACTOR = `specification { element actor
 element service }
model { u = actor { v = actor }
 s = service
 u.v -> s }
views { dynamic view d { variant sequence
 u.v -> s
 u -> s } }
`;

/** A new temporary directory holding `files`. */
export function validationDirectory(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'likec4-mutator-validate-'));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(dir, name, '..'), { recursive: true });
    writeFileSync(join(dir, name), text, 'utf-8');
  }
  return dir;
}
