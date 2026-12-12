import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { ADMIN, expect, expectNoProblems, signIn, test } from './fixtures';

// Every theme on a full page: day and night, desktop and phone, two scenes. Also writes the screenshots for the manual
// pass to docs/themes/<id>/ when DASH_THEME_SHOTS=1. Run one theme with: pnpm e2e --grep theme:<id>
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const SHOTS = process.env['DASH_THEME_SHOTS'] === '1';

const THEMES: Record<string, { scenes: [string, string]; title: string }> = {
  space: { scenes: ['planet', 'nebula'], title: 'Mission log' },
  gloomy: { scenes: ['moor', 'city'], title: 'Appointments' },
  medieval: { scenes: ['map', 'hall'], title: 'Chronicle' },
  'hundred-acre': { scenes: ['wood', 'balloon'], title: 'Little Plans' },
  'middle-earth': { scenes: ['shire', 'mountains'], title: 'Reckoning of Days' },
};
const TILES: Array<[moduleId: string, x: number, y: number, w: number, h: number]> = [
  ['clock', 0, 0, 3, 2], ['weather', 3, 0, 4, 2], ['moon', 7, 0, 2, 2], ['network', 9, 0, 3, 2],
  ['calendar', 0, 2, 4, 4], ['todo', 4, 2, 3, 4], ['daily', 7, 2, 5, 2], ['countdowns', 7, 4, 3, 2], ['stocks', 10, 4, 2, 2],
];
/** A day in the future of the real clock, so lists that the server filters by date show it. */
const inDays = (n: number): string => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

async function seed(page: Page, name: string, scene: string): Promise<{ pageId: string; snapshots: object[]; headers: Record<string, string> }> {
  const csrf = ((await (await page.request.get('/api/me')).json()) as { csrf: string }).csrf;
  const headers = { 'X-CSRF': csrf };
  const post = async (url: string, data: object): Promise<{ id: string }> => {
    const res = await page.request.post(url, { headers, data });
    expect(res.ok(), `${url}: ${await res.text()}`).toBe(true);
    return (await res.json()) as { id: string };
  };
  const { id: pageId } = await post('/api/pages', { name, background: scene });
  const snapshots: object[] = [];
  for (const [moduleId, x, y, w, h] of TILES) {
    const { id } = await post('/api/instances', { pageId, moduleId, layout: { x, y, w, h }, ...(moduleId === 'clock' ? { settings: { showSeconds: true } } : {}) });
    const data: unknown = JSON.parse(readFileSync(join(root, 'modules', moduleId, 'fixtures', 'tile.json'), 'utf8'));
    snapshots.push({ type: 'snapshot', snapshot: { instanceId: id, data, updatedAt: new Date().toISOString(), stale: false } });
  }
  // Items belong to the user, not to the page: the first theme's test adds them, the others find them.
  const titles = async (moduleId: string): Promise<string[]> => {
    const list = (await (await page.request.get(`/api/m/${moduleId}/items`)).json()) as { items: Array<{ title: string }> };
    return list.items.map((i) => i.title);
  };
  const quests = await titles('todo');
  for (const title of ['Call the plumber', 'Bins out', 'Pay the invoice']) if (!quests.includes(title)) await post('/api/m/todo/items', { list: 'week', title });
  const dates = await titles('countdowns');
  for (const [title, days] of [['Trip', 12], ['Concert', 97]] as const) if (!dates.includes(title)) await post('/api/m/countdowns/items', { kind: 'countdown', title, date: inDays(days) });
  return { pageId, snapshots, headers };
}

for (const [id, theme] of Object.entries(THEMES)) {
  test(`theme:${id} shows every tile by day and night on desktop and phone`, async ({ page, problems }) => {
    test.setTimeout(120_000);
    await signIn(page, ADMIN);
    const { pageId, snapshots, headers } = await seed(page, `Theme ${id}`, theme.scenes[0]);
    try {
      // The modules' fixtures instead of the live stream: same picture on every run, no network.
      await page.addInitScript((events: object[]) => {
        class FakeEventSource {
          onmessage: ((e: { data: string }) => void) | null = null;
          onerror: (() => void) | null = null;
          constructor() {
            setTimeout(() => events.forEach((e) => this.onmessage?.({ data: JSON.stringify(e) })), 50);
          }
          close(): void {}
        }
        (window as unknown as { EventSource: unknown }).EventSource = FakeEventSource;
      }, snapshots);

      for (const scene of theme.scenes) {
        await page.request.patch(`/api/pages/${pageId}`, { headers, data: { background: scene } });
        for (const mode of ['day', 'night']) {
          await page.request.patch('/api/me/prefs', { headers, data: { theme: id, modePolicy: mode } });
          for (const [device, size] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]] as const) {
            await page.setViewportSize(size);
            await page.goto(`/p/${pageId}`);
            const html = page.locator('html');
            await expect(html).toHaveAttribute('data-theme', id);
            await expect(html).toHaveAttribute('data-mode', mode);
            await expect(page.getByRole('heading', { name: theme.title })).toBeVisible();
            await expect(page.locator('.db-background canvas, .db-background img')).toHaveCount(1);
            await expect(page.locator('[data-failed]')).toHaveCount(0);
            await page.evaluate(() => document.fonts.ready.then(() => undefined));
            await page.waitForTimeout(400); // page fade-in
            expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${scene} ${mode} ${device}: sideways scrolling`).toBeLessThanOrEqual(0);
            // The drawing of an illustrated tile is whole and big enough to read.
            const art = await page.locator('[data-part="tile"] [data-part="art"]').evaluateAll((els) =>
              els.map((el) => {
                const [a, t] = [el.getBoundingClientRect(), el.closest('[data-part="tile"]')!.getBoundingClientRect()];
                const name = el.closest('[data-module-id]')?.getAttribute('data-module-id');
                return { name, ok: a.height >= 44 && a.width >= 44 && a.top >= t.top && a.bottom <= t.bottom && a.left >= t.left && a.right <= t.right };
              }),
            );
            expect(art.length).toBeGreaterThan(1);
            expect(art.filter((a) => !a.ok), `${scene} ${mode} ${device}`).toEqual([]);
            if (SHOTS) {
              const dir = join(root, 'docs', 'themes', id);
              mkdirSync(dir, { recursive: true });
              await page.screenshot({ path: join(dir, `${scene}-${mode}-${device}.jpg`), type: 'jpeg', quality: 70 });
            }
          }
        }
      }

      // The theme's pane transition ends with the pane gone.
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`/p/${pageId}`);
      await page.getByRole('button', { name: theme.title, exact: true }).click();
      await expect(page.getByRole('dialog', { name: theme.title })).toBeVisible();
      if (SHOTS) {
        await page.waitForTimeout(500); // the pane's own transition
        await page.screenshot({ path: join(root, 'docs', 'themes', id, 'pane-night-desktop.jpg'), type: 'jpeg', quality: 70 });
      }
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expectNoProblems(problems);
    } finally {
      await page.request.patch('/api/me/prefs', { headers, data: { theme: 'default', modePolicy: 'system' } });
      await page.request.delete(`/api/pages/${pageId}`, { headers });
    }
  });
}
