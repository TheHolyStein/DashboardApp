/* global process, console */
// Gzip sizes of the built web app against the CLAUDE.md budgets (shell JS < 150 KB, module client chunk < 60 KB).
//   node tools/perf/bundle.mjs [apps/web/dist]
// "Shell JS" = every JS file index.html loads or modulepreloads. A module chunk is the JS chunk that holds the most
// `module.<id>.` or `m.<id>.` i18n keys (module chunks are all named client-*.js, so the id is not in the file name).
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
const dist = process.argv[2] ?? 'apps/web/dist';
const gz = (f) => gzipSync(readFileSync(f)).length;
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const shellFiles = [...new Set([...html.matchAll(/(?:src|href)="\/?(assets\/[^"]+\.js)"/g)].map((m) => m[1]))];
const shell = shellFiles.reduce((s, f) => s + gz(join(dist, f)), 0);
const assets = readdirSync(join(dist, 'assets')).filter((f) => /^(client|calendar)-.*\.js$/.test(f)); // module entry chunks only
const modules = ['pantry', 'recipes', 'basket', 'calendar'];
const rows = modules.map((id) => {
  let best = { f: '', n: 0 };
  for (const f of assets) {
    const src = readFileSync(join(dist, 'assets', f), 'utf8');
    const n = src.split(`module.${id}.`).length + src.split(`m.${id}.`).length - 2;
    if (n > best.n) best = { f, n };
  }
  return { module: id, chunk: best.f, gzipKB: best.f ? +(gz(join(dist, 'assets', best.f)) / 1024).toFixed(1) : null, budgetKB: 60 };
});
const out = { shell: { files: shellFiles.length, gzipKB: +(shell / 1024).toFixed(1), budgetKB: 150 }, modules: rows };
console.log(JSON.stringify(out, null, 2));
process.exit(out.shell.gzipKB >= 150 || rows.some((r) => r.gzipKB === null || r.gzipKB >= 60) ? 1 : 0);
