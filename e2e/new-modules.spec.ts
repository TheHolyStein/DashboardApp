import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { ADMIN, apiAs, expect, expectNoProblems, test, type Api } from './fixtures';

// The productivity/practical/fun modules against the real server: module unit tests mock the API, so only this
// catches a tile or detail that breaks on a fresh, empty database.
const MODULES = [
  'pomodoro', 'kanban', 'goals', 'timetrack', 'journal', 'matrix', 'reading', 'breathe', 'bills', 'plants', 'maintenance',
  'meters', 'expenses', 'water', 'checklists', 'decider', 'sudoku', 'scoreboard', 'polls', 'pet', 'trivia',
] as const;

let admin: Api;
let pageId = '';
const instances = new Map<string, string>();

const create = async (url: string, data: object): Promise<string> => {
  const res = await admin.send('POST', url, data);
  expect(res.ok(), `${url}: ${await res.text()}`).toBe(true);
  return (await admin.json<{ id: string }>(res)).id;
};

/** Like `signIn` in fixtures, but for both layouts (phones have no page tabs). */
async function signIn(page: Page, user: { name: string; password: string }): Promise<void> {
  await page.goto('/');
  await page.getByLabel('Name').fill(user.name);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: `Account menu for ${user.name}` })).toBeVisible();
}

test.beforeAll(async () => {
  admin = await apiAs(ADMIN);
  pageId = await create('/api/pages', { name: 'New modules' });
  for (const [i, moduleId] of MODULES.entries()) {
    const layout = { x: (i % 3) * 4, y: Math.floor(i / 3) * 4, w: 4, h: 4 };
    instances.set(moduleId, await create('/api/instances', { pageId, moduleId, layout }));
  }
});

test.afterAll(async () => {
  await admin.dispose();
  admin = await apiAs(ADMIN); // the many sign-ins above evicted the first session
  const res = await admin.send('DELETE', `/api/pages/${pageId}`);
  expect(res.ok(), await res.text()).toBe(true);
  await admin.dispose();
});

for (const { label, size } of [
  { label: 'desktop', size: { width: 1280, height: 900 } },
  { label: 'phone', size: { width: 360, height: 800 } },
] as const) {
  test.describe(`new modules on ${label}`, () => {
    test.use({ viewport: size });

    test('all tiles render together without errors', async ({ page, problems }) => {
      await signIn(page, ADMIN);
      await page.goto(`/p/${pageId}`);
      for (const id of MODULES) await expect(page.locator(`section.tile[data-module-id="${id}"]`)).toBeVisible();
      await page.waitForTimeout(1500);
      await expectNoProblems(problems);
    });

    for (const id of MODULES) {
      test(`${id}: detail opens, is accessible and fits the screen`, async ({ page, problems }) => {
        await signIn(page, ADMIN);
        await page.goto(`/p/${pageId}?d=${instances.get(id) ?? ''}`);
        const dialog = page.getByRole('dialog');
        await expect(dialog).toBeVisible();
        await page.waitForTimeout(1000); // caller-scoped loads
        await expect(dialog.getByRole('alert')).toHaveCount(0);
        const { violations } = await new AxeBuilder({ page }).include('dialog[open]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
        expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 120)).join(' | ')}`)).toEqual([]);
        expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth), 'horizontal overflow').toBeLessThanOrEqual(1);
        await expectNoProblems(problems);
      });
    }
  });
}

test('pomodoro: start and pause from the tile', async ({ page, problems }) => {
  await signIn(page, ADMIN);
  await page.goto(`/p/${pageId}`);
  const tile = page.locator('section.tile[data-module-id="pomodoro"]');
  await tile.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(tile).toContainText(/24:5\d/); // a pause in the first second leaves the full round: still "Start"
  await tile.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(tile.getByRole('button', { name: 'Resume', exact: true })).toBeVisible();
  await expectNoProblems(problems);
});

test('kanban: the page creates a board and a card', async ({ page, problems }) => {
  await signIn(page, ADMIN);
  await page.goto('/?p=kanban');
  await page.getByLabel('New board').fill('House');
  await page.getByRole('button', { name: 'Create board' }).click();
  await expect(page.getByRole('heading', { name: 'To do' })).toBeVisible();
  await page.getByLabel('New card title').first().fill('Paint the fence');
  await page.getByLabel('New card title').first().press('Enter');
  await expect(page.getByText('Paint the fence')).toBeVisible();
  await expectNoProblems(problems);
});
