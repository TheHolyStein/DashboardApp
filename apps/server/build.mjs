// Production bundle: dist/main.js (server), dist/cli.js (admin CLI), code-split chunks for modules, dist/drizzle/.
// The @dash/* workspace packages are source-only TypeScript, so they and the generated module registry are
// bundled. Everything else listed in package.json "dependencies" stays external and is loaded from
// node_modules at runtime (better-sqlite3 and @node-rs/argon2 are native; fastify and the rest load fine
// unbundled and keep readable stack traces).
import { cpSync, existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { build } from 'esbuild';

const root = new URL('.', import.meta.url);
const pkg = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
const thirdParty = (deps) => Object.keys(deps ?? {}).filter((name) => !name.startsWith('@dash/'));
const external = new Set(thirdParty(pkg.dependencies));

// Modules and themes are bundled into dist, but their third-party dependencies (sharp has a native loader in
// @img/sharp-*) must stay external. At runtime they resolve from apps/server/node_modules (the deploy runs one
// workspace-wide `pnpm install`; a module's own node_modules is not on the resolution path of dist/), so each of
// them has to be declared in this package.json too. The build fails when one is missing.
const missing = [];
for (const group of ['modules', 'themes']) {
  const dir = new URL(`../../${group}/`, root);
  if (!existsSync(dir)) continue;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = new URL(`${entry.name}/package.json`, dir);
    if (!entry.isDirectory() || !existsSync(file)) continue;
    for (const name of thirdParty(JSON.parse(readFileSync(file, 'utf8')).dependencies)) {
      external.add(name);
      if (!(name in (pkg.dependencies ?? {}))) missing.push(`${group}/${entry.name} needs "${name}"`);
    }
  }
}
if (missing.length > 0) {
  throw new Error(`Add these to apps/server/package.json "dependencies" (runtime resolution of external module deps):\n  ${missing.join('\n  ')}`);
}

rmSync(new URL('dist', root), { recursive: true, force: true });

await build({
  absWorkingDir: fileURLToPath(root),
  entryPoints: { main: 'src/main.ts', cli: 'src/auth/cli.ts' },
  outdir: 'dist',
  bundle: true,
  splitting: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  sourcemap: true,
  external: [...external],
  define: { __DASH_VERSION__: JSON.stringify(pkg.version) },
  logLevel: 'info',
});

cpSync(new URL('drizzle', root), new URL('dist/drizzle', root), { recursive: true });
