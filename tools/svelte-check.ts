// svelte-check over module and theme .svelte files, using apps/web's svelte-check binary (no extra dependency).
// Run: `pnpm typecheck:svelte` (everything) or `node tools/svelte-check.ts <dir>` (one module/theme dir, any cwd).
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPO_ROOT } from './gen-registry.ts';

export function svelteCheck(dir?: string): number {
  const bin = path.join(REPO_ROOT, 'apps/web/node_modules/.bin/svelte-check');
  const workspace = dir ? path.resolve(dir) : REPO_ROOT;
  const res = spawnSync(
    bin,
    ['--tsconfig', path.join(REPO_ROOT, 'tools/tsconfig.svelte.json'), '--workspace', workspace, '--output', 'human'],
    { stdio: 'inherit', cwd: REPO_ROOT },
  );
  return res.status ?? 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = svelteCheck(process.argv[2]);
}
