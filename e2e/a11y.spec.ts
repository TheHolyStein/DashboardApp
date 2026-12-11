import { appendFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import type { Browser, Page } from '@playwright/test';
import { ADMIN, apiAs, expect, signIn, test, type Api } from './fixtures';

// Release task R3: accessibility and theme audit. Themes come from the theme registry the web build generated; every
// theme runs in day and night. Results are appended (as JSON lines) to $A11Y_RESULTS when set, for docs/themes/audit-v1.md.
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const RESULTS = process.env['A11Y_RESULTS'];
const record = (row: Record<string, unknown>): void => {
  if (RESULTS) appendFileSync(RESULTS, `${JSON.stringify(row)}\n`);
};

const registry = readFileSync(join(root, 'apps/web/src/generated/themes.ts'), 'utf8');
const THEMES = [...registry.matchAll(/meta: \{ id: "([a-z][a-z0-9-]*)"/g)].map((m) => m[1] as string);
const MODES = ['day', 'night'] as const;
/** The first scene of each theme that has scenes (see themes.spec.ts); the default theme keeps its own background. */
const SCENE: Record<string, string> = { space: 'planet', gloomy: 'moor', medieval: 'map' };

const TILES: Array<[moduleId: string, x: number, y: number, w: number, h: number]> = [
  ['clock', 0, 0, 3, 2], ['weather', 3, 0, 4, 2], ['moon', 7, 0, 2, 2], ['network', 9, 0, 3, 2],
  ['calendar', 0, 2, 4, 4], ['todo', 4, 2, 3, 4], ['daily', 7, 2, 5, 2], ['countdowns', 7, 4, 3, 2], ['stocks', 10, 4, 2, 2],
];

let admin: Api;
let pageId = '';
let todoInstance = '';
let snapshots: object[] = [];

/** The modules' fixtures instead of the live stream: the same picture on every run, no network. */
async function fakeStream(page: Page): Promise<void> {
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
}

test.beforeAll(async () => {
  admin = await apiAs(ADMIN);
  const post = async (url: string, data: object): Promise<{ id: string }> => {
    const res = await admin.send('POST', url, data);
    expect(res.ok(), `${url}: ${await res.text()}`).toBe(true);
    return admin.json<{ id: string }>(res);
  };
  pageId = (await post('/api/pages', { name: 'A11y audit' })).id;
  snapshots = [];
  for (const [moduleId, x, y, w, h] of TILES) {
    const { id } = await post('/api/instances', { pageId, moduleId, layout: { x, y, w, h } });
    if (moduleId === 'todo') todoInstance = id;
    const data: unknown = JSON.parse(readFileSync(join(root, 'modules', moduleId, 'fixtures', 'tile.json'), 'utf8'));
    snapshots.push({ type: 'snapshot', snapshot: { instanceId: id, data, updatedAt: new Date().toISOString(), stale: false } });
  }
});

test.afterAll(async () => {
  if (!admin) return;
  await admin.send('PATCH', '/api/me/prefs', { theme: 'default', modePolicy: 'system' }).catch(() => undefined);
  await admin.send('DELETE', `/api/pages/${pageId}`).catch(() => undefined);
  await admin.dispose();
});

async function useTheme(_page: Page, theme: string, mode: string): Promise<void> {
  // Every browser sign-in adds a session; the server keeps a limited number per user, so the seeding session can be
  // evicted during a long run: sign it in again when that happened.
  if ((await admin.get('/api/me')).status() === 401) {
    await admin.dispose();
    admin = await apiAs(ADMIN);
  }
  const prefs = await admin.send('PATCH', '/api/me/prefs', { theme, modePolicy: mode });
  expect(prefs.ok(), `prefs: ${prefs.status()} ${await prefs.text()}`).toBe(true);
  expect((await admin.send('PATCH', `/api/pages/${pageId}`, { background: SCENE[theme] ?? null })).ok()).toBe(true);
}

async function settle(page: Page, theme: string, mode: string): Promise<void> {
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', theme);
  await expect(html).toHaveAttribute('data-mode', mode);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.waitForTimeout(500); // page fade-in
}

async function violations(page: Page): Promise<string[]> {
  const result = await new AxeBuilder({ page }).analyze();
  return result.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
}

async function loginPage(browser: Browser, theme: string, mode: string): Promise<{ page: Page; close: () => Promise<void> }> {
  const context = await browser.newContext({ baseURL: process.env['E2E_BASE_URL'] ?? '' });
  const page = await context.newPage();
  await page.addInitScript((v: string) => localStorage.setItem('dash:last-theme', v), JSON.stringify({ theme, modePolicy: mode }));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  return { page, close: () => context.close() };
}

for (const theme of THEMES) {
  for (const mode of MODES) {
    test(`axe: theme ${theme} ${mode}: detail pane, settings, login have no serious or critical violations`, async ({ page, browser }) => {
      test.setTimeout(90_000);
      await fakeStream(page);
      await signIn(page, ADMIN);
      await useTheme(page, theme, mode);
      const found: Record<string, string[]> = {};

      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`/p/${pageId}?d=${todoInstance}`);
      await settle(page, theme, mode);
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.waitForTimeout(400); // the theme's pane transition
      found['detail pane'] = await violations(page);

      await page.goto(`/p/${pageId}?s=appearance`);
      await settle(page, theme, mode);
      await expect(page.getByRole('navigation', { name: 'Settings sections' })).toBeVisible();
      found['settings'] = await violations(page);

      const login = await loginPage(browser, theme, mode);
      try {
        await settle(login.page, theme, mode);
        found['login'] = await violations(login.page);
      } finally {
        await login.close();
      }

      for (const [surface, list] of Object.entries(found)) record({ kind: 'axe', theme, mode, surface, violations: list });
      expect(found).toEqual({ 'detail pane': [], settings: [], login: [] });
    });
  }
}

// DEFECT (release R3): axe `scrollable-region-focusable` (serious) on the dashboard in all 8 theme x mode combinations: the
// body of the Clock and Weather tiles (`section[data-module-id=clock|weather] .body`, and the weather `.text` column) scrolls
// but is not keyboard focusable. Fix: give the scrolling container `tabindex="0"` plus a label (or stop it overflowing) in
// the tile frame (packages/ui Tile `.body`) and the weather tile's `.layout .text`.
for (const theme of THEMES) {
  for (const mode of MODES) {
    test.fixme(`axe: theme ${theme} ${mode}: dashboard has no serious or critical violations`, async ({ page }) => {
      await fakeStream(page);
      await signIn(page, ADMIN);
      await useTheme(page, theme, mode);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`/p/${pageId}`);
      await settle(page, theme, mode);
      await expect(page.locator('section.tile[data-module-id="todo"]')).toBeVisible();
      const list = await violations(page);
      record({ kind: 'axe', theme, mode, surface: 'dashboard', violations: list });
      expect(list).toEqual([]);
    });
  }
}

test.describe('keyboard only (default theme)', () => {
  test('every tile is reachable by Tab, opens its pane with Enter and closes with Escape', async ({ page }) => {
    await fakeStream(page);
    await signIn(page, ADMIN);
    await useTheme(page, 'default', 'day');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/p/${pageId}`);
    await settle(page, 'default', 'day');
    const tiles = page.locator(`section.tile[data-page-id="${pageId}"]`);
    await expect(tiles).toHaveCount(TILES.length);
    const names = await tiles.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
    const reached = new Set<string>();
    await page.locator('body').click({ position: { x: 1, y: 1 } });
    for (let i = 0; i < 120 && reached.size < names.length; i++) {
      await page.keyboard.press('Tab');
      const tileName = await page.evaluate(() => document.activeElement?.closest('section.tile')?.getAttribute('aria-label') ?? '');
      if (tileName) reached.add(tileName);
      const visible = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return true;
        return getComputedStyle(el).outline !== '' && el.getBoundingClientRect().width > 0;
      });
      expect(visible).toBe(true);
    }
    expect([...reached].sort()).toEqual([...names].sort());
    // Open and close the pane of a tile through its focused opener.
    const opener = tiles.nth(5).getByRole('button').first();
    await opener.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(opener).toBeFocused();
  });

  test('edit mode is entered and left by keyboard, and a tile can be removed without a pointer', async ({ page }) => {
    await signIn(page, ADMIN);
    await page.goto(`/p/${pageId}`);
    const edit = page.getByRole('button', { name: 'Edit page' });
    await edit.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Done' })).toBeVisible();
    const remove = page.getByRole('button', { name: 'Remove Countdowns' });
    await remove.focus();
    await page.keyboard.press('Enter');
    const confirm = page.getByRole('dialog');
    await expect(confirm).toBeVisible();
    await page.keyboard.press('Escape'); // keep the tile: cancel by keyboard
    await expect(confirm).toHaveCount(0);
    await page.getByRole('button', { name: 'Done' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Edit page' })).toBeVisible();
  });

  // DEFECT (release R3): edit mode moves and resizes tiles with pointer drag only (gridstack, apps/web/src/lib/grid.ts and
  // apps/web/src/shell/Grid.svelte have no key handling), so a keyboard-only user cannot rearrange a page.
  // Proposed fix: per-tile "Move"/"Resize" controls in edit mode (arrow keys change gs-x/gs-y/gs-w/gs-h through pages.saveLayout).
  test.fixme('edit mode: a tile is moved with the keyboard', async ({ page }) => {
    await signIn(page, ADMIN);
    await page.goto(`/p/${pageId}`);
    await page.getByRole('button', { name: 'Edit page' }).click();
    const item = page.locator('.grid-stack-item').filter({ has: page.locator('section[data-module-id="clock"]') }).first();
    const x = (): Promise<number> => item.evaluate((el) => Number(el.getAttribute('gs-x')));
    const before = await x();
    await item.getByRole('button').first().focus();
    await page.keyboard.press('Alt+ArrowRight');
    await expect.poll(x).toBeGreaterThan(before);
  });

  test('sign out by keyboard', async ({ page }) => {
    await signIn(page, ADMIN);
    const menu = page.getByRole('button', { name: `Account menu for ${ADMIN.name}` });
    await menu.focus();
    await page.keyboard.press('Enter');
    const out = page.getByRole('button', { name: 'Sign out' });
    await expect(out).toBeVisible();
    await page.keyboard.press('Tab'); // Settings
    await page.keyboard.press('Tab'); // Sign out
    await expect(out).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  });
});

for (const theme of THEMES) {
  test(`reduced motion: theme ${theme} has no scene, pane or blinking animation`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    // Count animation frames requested by the page: a drawn scene keeps asking, a static one stops.
    await page.addInitScript(() => {
      const w = window as unknown as { __raf: number };
      w.__raf = 0;
      const orig = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (cb) => {
        w.__raf++;
        return orig(cb);
      };
    });
    await fakeStream(page);
    await signIn(page, ADMIN);
    await useTheme(page, theme, 'night');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/p/${pageId}`);
    await settle(page, theme, 'night');
    await expect(page.locator('html')).toHaveAttribute('data-intensity', 'static');

    const animations = (): Promise<string[]> =>
      page.evaluate(() =>
        document
          .getAnimations()
          .filter((a) => a.playState === 'running')
          .map((a) => {
            const t = a.effect?.getComputedTiming();
            const name = (a as CSSAnimation).animationName ?? (a as CSSTransition).transitionProperty ?? 'anim';
            return t && (t.iterations === Infinity || Number(t.duration) > 50) ? `${name} duration=${String(t.duration)} iterations=${String(t.iterations)}` : '';
          })
          .filter(Boolean),
      );
    expect(await animations(), 'running animations on the dashboard').toEqual([]);

    const frames = await page.evaluate(async () => {
      const w = window as unknown as { __raf: number };
      const a = w.__raf;
      await new Promise((r) => setTimeout(r, 1500));
      return w.__raf - a;
    });
    expect(frames, 'requestAnimationFrame calls in 1.5 s: the scene still animates').toBeLessThanOrEqual(3);

    // The pane's own transition: opening it leaves no long or endless animation behind.
    await page.goto(`/p/${pageId}?d=${todoInstance}`);
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.waitForTimeout(300);
    expect(await animations(), 'running animations with the pane open').toEqual([]);
    record({ kind: 'motion', theme, frames });
  });
}

const PHONE = { width: 360, height: 780 };
for (const theme of THEMES) {
  for (const mode of MODES) {
    test(`360 px: theme ${theme} ${mode} has no sideways scrolling and a full-screen pane`, async ({ page, browser }) => {
      test.setTimeout(90_000);
      await fakeStream(page);
      await signIn(page, ADMIN);
      await useTheme(page, theme, mode);
      await page.setViewportSize(PHONE);
      const overflow = (): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      const rows: Record<string, number> = {};

      await page.goto(`/p/${pageId}`);
      await settle(page, theme, mode);
      rows['dashboard'] = await overflow();
      // Every settings section is a page of its own.
      for (const section of ['account', 'appearance', 'pages', 'push', 'users', 'grants', 'modules', 'links', 'about']) {
        await page.goto(`/p/${pageId}?s=${section}`);
        await settle(page, theme, mode);
        rows[`settings:${section}`] = await overflow();
      }
      await page.goto(`/p/${pageId}?d=${todoInstance}`);
      await settle(page, theme, mode);
      const pane = page.getByRole('dialog');
      await expect(pane).toBeVisible();
      await page.waitForTimeout(400);
      rows['pane'] = await overflow();
      const box = (await pane.boundingBox())!;
      const full = Math.abs(box.width - PHONE.width) <= 1 && Math.abs(box.height - PHONE.height) <= 1 && box.x <= 1 && box.y <= 1;

      const login = await loginPage(browser, theme, mode);
      try {
        await login.page.setViewportSize(PHONE);
        await settle(login.page, theme, mode);
        rows['login'] = await login.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      } finally {
        await login.close();
      }
      record({ kind: 'phone', theme, mode, overflow: rows, paneFull: full, pane: box });
      for (const [where, px] of Object.entries(rows)) expect(px, `${where}: sideways scrolling`).toBeLessThanOrEqual(0);
      expect(full, `pane is ${box.width}x${box.height} at ${box.x},${box.y}, not the whole ${PHONE.width}x${PHONE.height} screen`).toBe(true);
    });
  }
}

// DEFECT (release R3): at 360 px most controls are smaller than 44 px: page tabs 37 px high, top-bar icon buttons 35-41 x 37,
// tile opener buttons 21 px high, tile settings 32x32, pane close 29x30, pane tabs 41 px, buttons/inputs 39-41 px.
// Fix: raise the shared control minimum (packages/ui Button/IconButton, shell TopBar/PageTabs/TileHost header) to 44 px under (pointer: coarse) / narrow viewports.
test.fixme('360 px: tap targets are at least 44 px (default theme, dashboard, pane, settings)', async ({ page }) => {
  test.setTimeout(60_000);
  await fakeStream(page);
  await signIn(page, ADMIN);
  await useTheme(page, 'default', 'day');
  await page.setViewportSize(PHONE);
  const small = async (): Promise<string[]> =>
    page.evaluate(() => {
      const out: string[] = [];
      const sel = 'a[href], button, input:not([type="hidden"]), select, textarea, [role="button"], [role="tab"], [role="menuitem"], summary';
      for (const el of document.querySelectorAll<HTMLElement>(sel)) {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        if (r.width === 0 || r.height === 0 || cs.visibility === 'hidden' || cs.display === 'none' || el.closest('[inert]')) continue;
        if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio') && el.closest('label')) {
          const lr = el.closest('label')!.getBoundingClientRect();
          if (lr.width >= 44 && lr.height >= 44) continue;
        }
        if (r.width < 44 || r.height < 44) {
          const name = el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 24) ?? '';
          out.push(`${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? `.${el.className.split(' ')[0]}` : ''} "${name}" ${Math.round(r.width)}x${Math.round(r.height)}`);
        }
      }
      return out;
    });
  const bad: Record<string, string[]> = {};
  await page.goto(`/p/${pageId}`);
  await settle(page, 'default', 'day');
  bad['dashboard'] = await small();
  await page.goto(`/p/${pageId}?d=${todoInstance}`);
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.waitForTimeout(400);
  bad['pane'] = await small();
  await page.goto(`/p/${pageId}?s=appearance`);
  await expect(page.getByRole('navigation', { name: 'Settings sections' })).toBeVisible();
  bad['settings'] = await small();
  record({ kind: 'targets', bad });
  expect(bad).toEqual({ dashboard: [], pane: [], settings: [] });
});
