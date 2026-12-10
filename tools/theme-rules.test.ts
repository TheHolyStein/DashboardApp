// Rules that span themes, modules and the shell, so neither side's own suite can check them.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import type { ThemeManifest } from '../packages/contract/src/index.ts';
import { REPO_ROOT } from './gen-registry.ts';

const read = (file: string): string => readFileSync(path.join(REPO_ROOT, file), 'utf8');
const sources = ['apps/web/src', 'packages/ui/src', 'modules']
  .flatMap((dir) => readdirSync(path.join(REPO_ROOT, dir), { recursive: true, encoding: 'utf8' }).map((f) => path.join(dir, f)))
  .filter((f) => /\.(svelte|ts)$/.test(f) && !/node_modules|generated|\.test\.ts$|[/\\](tests?|fixtures)[/\\]/.test(f))
  .map((file) => ({ file, text: read(file) }));
const moduleIds = readdirSync(path.join(REPO_ROOT, 'modules'));
const themeIds = readdirSync(path.join(REPO_ROOT, 'themes'));

const luminance = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string): number => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
};

describe.each(themeIds)('theme %s', (id) => {
  test.each(['day', 'night'])('every colour used for text reaches 4.5:1 (%s)', (mode) => {
    const block = new RegExp(`\\[data-mode="${mode}"\\]\\s*\\{([^}]*)\\}`).exec(read(`themes/${id}/tokens.css`))?.[1] ?? '';
    const token = (name: string): string => new RegExp(`--db-${name}:\\s*(#[0-9a-f]{6});`).exec(block)?.[1] ?? `missing ${name}`;
    const low: string[] = [];
    for (const [text, on] of [...['fg', 'muted', 'accent', 'accent-2', 'ok', 'warn', 'crit'].map((c) => [c, 'surface']), ['fg', 'surface-2'], ['muted', 'surface-2']] as Array<[string, string]>) {
      const ratio = contrast(token(text), token(on));
      if (!(ratio >= 4.5)) low.push(`${text} on ${on}: ${ratio.toFixed(2)}`);
    }
    expect(low).toEqual([]);
  });

  test('the voice only renames texts that exist, with the same placeholders', async () => {
    const theme = ((await import(path.join(REPO_ROOT, 'themes', id, 'theme.ts'))) as { default: ThemeManifest }).default;
    const wrong: string[] = [];
    for (const [key, value] of Object.values(theme.strings).flatMap((s) => Object.entries(s))) {
      const name = /^module\.(.+)\.name$/.exec(key);
      if (name) {
        if (!moduleIds.includes(name[1] ?? '')) wrong.push(`${key}: no such module`);
        continue;
      }
      const call = new RegExp(`['"]${key.replaceAll('.', '\\.')}['"],\\s*(['"])(.*?)\\1`);
      const fallback = sources.map((s) => call.exec(s.text)?.[2]).find((f) => f !== undefined);
      const slots = (s: string): string => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort().join();
      if (fallback === undefined) wrong.push(`${key}: not used anywhere`);
      else if (slots(fallback) !== slots(value)) wrong.push(`${key}: placeholders differ from "${fallback}"`);
    }
    expect(wrong).toEqual([]);
  });
});

test('text on the accent colour follows the theme: accents are bright in night modes, so fixed white is unreadable', () => {
  const fixed = sources.flatMap(({ file, text }) =>
    [...text.matchAll(/[^{}]*\{([^{}]*background(?:-color)?:\s*var\(--db-accent[^{}]*)\}/g)]
      .filter((m) => /(?<![-\w])color:\s*(#|white|var\(--db-on-accent)/.test(m[1] ?? ''))
      .map((m) => `${file}: ${m[0].trim()}`),
  );
  expect(fixed).toEqual([]);
});
