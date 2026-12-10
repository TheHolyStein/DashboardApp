// Renders the still images of a theme's canvas scenes from their own draw functions.
// Run: node tools/theme-stills.ts <theme> [scene...]   (needs Playwright's Chromium)
//
// A scene `background/<id>.ts` exports `create<Id>`; the results are `background/<id>-day.webp` and `<id>-night.webp`.
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { REPO_ROOT } from './gen-registry.ts';

type Esbuild = {
  build(options: object): Promise<{ outputFiles: Array<{ text: string }> }>;
};
const esbuild = createRequire(path.join(REPO_ROOT, 'apps/server/package.json'))('esbuild') as Esbuild;

const SIZE = { width: 1600, height: 1000 };
const MAX_BYTES = 150 * 1024;

const [theme, ...only] = process.argv.slice(2);
if (!theme) throw new Error('usage: node tools/theme-stills.ts <theme> [scene...]');
const dir = path.join(REPO_ROOT, 'themes', theme, 'background');
const scenes = readdirSync(dir)
  .filter((f) => f.endsWith('.svelte'))
  .map((f) => f.replace('.svelte', '').toLowerCase())
  .filter((id) => existsSync(path.join(dir, `${id}.ts`)) && (only.length === 0 || only.includes(id)));

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: SIZE });
  for (const id of scenes) {
    const create = `create${id.charAt(0).toUpperCase()}${id.slice(1)}`;
    const bundle = await esbuild.build({
      stdin: {
        contents: `import { ${create} as create } from './${id}.ts';
          import { rng, WEATHERS } from '@dash/ui/scene-kit';
          window.still = (mode, w, h) => {
            const make = (cw, ch, paint, scale = 1) => {
              const el = document.createElement('canvas');
              el.width = Math.ceil(cw * scale); el.height = Math.ceil(ch * scale);
              const c = el.getContext('2d'); c.setTransform(scale, 0, 0, scale, 0, 0); paint(c); return el;
            };
            const night = mode === 'night' ? 1 : 0;
            const frame = { t: 0, animate: false, night, sun: night ? -18 : 35, moon: 0.5, sincePage: Infinity, weather: Object.fromEntries(WEATHERS.map((k) => [k, 0])) };
            const draw = create({ w, h, rand: rng('${theme}/${id}'), layer: make });
            return make(w, h, (c) => draw(c, frame));
          };
          window.encode = (mode, w, h, q) => window.still(mode, w, h).toDataURL('image/webp', q);`,
        resolveDir: dir,
        loader: 'ts',
      },
      bundle: true,
      write: false,
      format: 'iife',
    });
    await page.goto('about:blank');
    await page.addScriptTag({ content: bundle.outputFiles[0]?.text ?? '' });
    for (const mode of ['day', 'night']) {
      let bytes = Buffer.alloc(0);
      for (const quality of [0.85, 0.75, 0.6, 0.45]) {
        const url = await page.evaluate<string>(`encode('${mode}', ${SIZE.width}, ${SIZE.height}, ${quality})`);
        bytes = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
        if (bytes.length <= MAX_BYTES) break;
      }
      writeFileSync(path.join(dir, `${id}-${mode}.webp`), bytes);
      console.log(`${theme}/${id}-${mode}.webp ${Math.round(bytes.length / 1024)} KB`);
    }
  }
} finally {
  await browser.close();
}
