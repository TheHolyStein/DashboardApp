// Fast loop for one module: gen once, then typecheck (tsc + svelte-check), eslint on its dir, its vitest project.
// Run: pnpm check:module <id>
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generate, ID_RE, REPO_ROOT } from './gen-registry.ts';
import { svelteCheck } from './svelte-check.ts';

// Through a shell: `pnpm` is a shim script on some installs (ENOEXEC without one). `id` is ID_RE-validated.
function step(name: string, cmd: string): boolean {
  console.log(`\n== ${name}`);
  return (spawnSync(cmd, { shell: true, stdio: 'inherit', cwd: REPO_ROOT }).status ?? 1) === 0;
}

export function checkModule(id: string): number {
  if (!ID_RE.test(id) || !existsSync(path.join(REPO_ROOT, 'modules', id))) {
    console.error(`unknown module "${id}" (usage: pnpm check:module <id>)`);
    return 1;
  }
  const gen = generate(REPO_ROOT);
  gen.messages.forEach((m) => console.error(m));
  if (gen.exitCode !== 0) return 1;
  const pkg = `@dash/module-${id}`;
  const failed: string[] = [];
  if (!step('tsc', `pnpm --filter ${pkg} typecheck`)) failed.push('tsc');
  console.log('\n== svelte-check');
  if (svelteCheck(path.join(REPO_ROOT, 'modules', id)) !== 0) failed.push('svelte-check');
  if (!step('eslint', `pnpm exec eslint modules/${id}`)) failed.push('eslint');
  if (!step('vitest', `pnpm --filter ${pkg} test`)) failed.push('vitest');
  console.log(failed.length ? `\nFAILED: ${failed.join(', ')}` : `\nmodule ${id}: all green`);
  return failed.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const id = process.argv[2];
  process.exitCode = id ? checkModule(id) : (console.error('usage: pnpm check:module <id>'), 1);
}
