import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { ADMIN, apiAs, expect, expectNoProblems, test } from './fixtures';

// Kitchen and full pages, end to end: recipe -> meal plan -> calendar -> basket -> todo day list, on desktop and on a
// 400 px phone. The browser runs in UTC (like the server) so "next Monday" is the same day for both.
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const FIXTURE = resolve(root, 'modules/recipes/fixtures/import/jsonld-simple.html');

const DAY = 86_400_000;
const ymd = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const todayUtc = (): string => ymd(Date.now());
/** Monday of next week, which is where the planner lands after one click on "Next week". */
function nextMonday(): string {
  const now = new Date(todayUtc() + 'T00:00:00Z').getTime();
  const sinceMonday = (new Date(now).getUTCDay() + 6) % 7;
  return ymd(now - sinceMonday * DAY + 7 * DAY);
}

/** Sign in without waiting for the Today tab: on a phone the dashboard tabs live in the account menu. */
async function signIn(page: Page, user: { name: string; password: string }): Promise<void> {
  await page.goto('/');
  await page.getByLabel('Name').fill(user.name);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: `Account menu for ${user.name}` })).toBeVisible();
}

const open = async (page: Page, module: string, params: Record<string, string> = {}): Promise<void> => {
  const q = new URLSearchParams({ p: module, ...Object.fromEntries(Object.entries(params).map(([k, v]) => [`pp.${k}`, v])) });
  await page.goto(`/?${q.toString()}`);
};

const VIEWPORTS = [
  { label: 'desktop', size: { width: 1280, height: 900 } },
  { label: 'phone', size: { width: 400, height: 800 } },
] as const;

for (const { label, size } of VIEWPORTS) {
  test.describe(`kitchen on ${label}`, () => {
    test.describe.configure({ mode: 'serial' });
    test.use({ viewport: size, timezoneId: 'UTC' });

    const recipe = `Pasta ${label} ${Date.now()}`;
    const pasta = `Nudeln ${label}`;
    const apple = `Apfel ${label}`;
    const milk = `Milk ${label}`;
    const todo = `Water the plants ${label} ${Date.now()}`;
    const monday = nextMonday();

    test('create a recipe with two ingredients and a tag, then plan it for 4', async ({ page, problems }) => {
      await signIn(page, ADMIN);
      await open(page, 'recipes');
      await page.getByRole('button', { name: '+ New' }).click();
      await page.getByLabel('Title').fill(recipe);
      await page.getByLabel('Servings').first().fill('2');
      await page.getByLabel('Ingredients, one per line').fill(`200 g ${pasta}\n1 piece ${apple}`);
      await page.getByLabel('New tag').fill('easy');
      await page.getByLabel('New tag').press('Enter');
      await expect(page.getByRole('group', { name: 'Tags' }).getByText('easy').first()).toBeVisible();
      await page.getByRole('button', { name: 'Save' }).click();
      await expect(page.getByRole('heading', { name: recipe })).toBeVisible();

      // Meal plan: next week, Monday, 4 servings.
      await page.getByRole('button', { name: 'Meal plan' }).click();
      await page.getByRole('button', { name: 'Next week' }).click();
      await page.locator(`section.day[data-day="${monday}"] [data-add]`).click();
      const form = page.getByRole('form', { name: 'Plan a meal' });
      await form.getByLabel('Recipe').selectOption({ label: recipe });
      await form.getByLabel('Servings').fill('4');
      await form.getByRole('button', { name: 'Save' }).click();
      const entry = page.locator(`section.day[data-day="${monday}"] [data-entry]`).filter({ hasText: recipe });
      await expect(entry).toBeVisible();
      await expect(entry.getByText(ADMIN.name)).toBeAttached(); // creator chip
      await expectNoProblems(problems);
    });

    test('calendar shows the meal with the creator chip', async ({ page, problems }) => {
      await signIn(page, ADMIN);
      await open(page, 'calendar', { view: 'day', date: monday });
      const item = page.locator('[data-kind="meal"]').filter({ hasText: recipe });
      await expect(item).toBeVisible();
      await expect(item.getByText(ADMIN.name)).toBeAttached();
      await expectNoProblems(problems);
    });

    test('basket shows scaled ingredients, a recipe can be switched off, items move into the basket', async ({ page, problems }) => {
      await signIn(page, ADMIN);
      await open(page, 'basket');
      await page.getByRole('button', { name: 'Next week' }).click();
      // 200 g and 1 piece for 2 servings, planned for 4: doubled.
      await expect(page.getByRole('checkbox', { name: new RegExp(`400.*${pasta}`) })).toBeVisible();
      await expect(page.getByRole('checkbox', { name: new RegExp(`2.*${apple}`) })).toBeVisible();

      const include = page.getByRole('checkbox', { name: `Include ${recipe}` });
      await include.uncheck();
      await expect(page.getByRole('checkbox', { name: new RegExp(pasta) })).toHaveCount(0);
      await expect(page.getByRole('checkbox', { name: new RegExp(apple) })).toHaveCount(0);
      await include.check();
      await expect(page.getByRole('checkbox', { name: new RegExp(pasta) })).toBeVisible();

      await page.getByLabel('Add item').fill(milk);
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      await expect(page.getByRole('checkbox', { name: new RegExp(milk) })).toBeVisible();
      await expectNoProblems(problems);
    });

    // FIXME(real bug, modules/basket): ticking a row never reaches the server. BasketStore.toggleRow posts to
    // `/needs/<key>/toggle?tz=<zone>`; the shell's moduleApi rejects any path containing `?` (checkModulePath in
    // apps/web/src/lib/api.ts), so no request is made, the optimistic tick is dropped by the refresh and an error
    // shows. Expected: the row moves under "In the basket". Actual: it stays open. Unit tests mock the api and miss it.
    test.fixme('ticking a basket row moves it to "In the basket"', async ({ page }) => {
      await signIn(page, ADMIN);
      await open(page, 'basket');
      await page.getByRole('checkbox', { name: new RegExp(milk) }).click();
      await page.getByRole('button', { name: /^In the basket \(/ }).click();
      await expect(page.getByRole('checkbox', { name: new RegExp(milk) })).toBeChecked();
    });

    test('todo day list: item with a sub-item, both ticked, calendar shows it done', async ({ page, problems }) => {
      await signIn(page, ADMIN);
      await open(page, 'calendar', { view: 'day', date: todayUtc() });
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      await page.getByTestId('add-todo').click();
      await page.getByTestId('todo-title').fill(todo);
      await page.getByRole('button', { name: 'Add', exact: true }).last().click();
      const item = page.locator('[data-kind="todo"]').filter({ hasText: todo });
      await expect(item).toBeVisible();
      await expect(item.getByRole('checkbox')).not.toBeChecked();

      // Todo has no full page: the sub-item and its tick go through the module routes the todo tile uses.
      const api = await apiAs(ADMIN);
      try {
        const list = await api.json<{ items: Array<{ id: string; title: string }> }>(await api.get('/api/m/todo/items?list=day'));
        const parent = list.items.find((i) => i.title === todo);
        expect(parent).toBeDefined();
        const sub = await api.send('POST', '/api/m/todo/items', { list: 'day', title: `${todo} sub`, parentId: parent?.id });
        expect(sub.ok()).toBe(true);
        const { itemId } = await api.json<{ itemId: string }>(sub);
        expect((await api.send('POST', `/api/m/todo/items/${itemId}/toggle`)).ok()).toBe(true);
      } finally {
        await api.dispose();
      }

      await item.getByRole('checkbox').check();
      await expect(item.getByRole('checkbox')).toBeChecked();
      await page.reload();
      await expect(page.locator('[data-kind="todo"]').filter({ hasText: todo }).getByRole('checkbox')).toBeChecked();
      await expectNoProblems(problems);
    });
  });
}

test.describe('recipe import', () => {
  test.use({ viewport: { width: 1280, height: 900 }, timezoneId: 'UTC' });

  // The server refuses private addresses (SSRF guard), so no local fixture server can be reached through
  // host.http. The page's import call is answered in the browser with the draft the server's JSON-LD mapper makes
  // from modules/recipes/fixtures/import/jsonld-simple.html; the editor, save and list are real.
  test('an imported draft opens in the editor and saves', async ({ page, problems }) => {
    const html = readFileSync(FIXTURE, 'utf8');
    const ld = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '{}') as {
      name: string;
      recipeIngredient: string[];
      recipeInstructions: Array<{ text: string }>;
    };
    let asked = '';
    await page.route('**/api/m/recipes/import', async (route) => {
      asked = (route.request().postDataJSON() as { url: string }).url;
      await route.fulfill({
        json: {
          draft: {
            title: ld.name, servings: 4, prepMin: 10, cookMin: 75, sourceUrl: asked,
            ingredients: ld.recipeIngredient.map((raw) => ({ raw })),
            steps: ld.recipeInstructions.map((s) => ({ text: s.text })), tagIds: [],
          },
          suggestedTags: ['soup'],
          warnings: [],
        },
      });
    });
    await signIn(page, ADMIN);
    await open(page, 'recipes');
    await page.getByRole('button', { name: 'Import from URL' }).click();
    await page.getByLabel('Recipe address').fill('https://example.org/soup');
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await expect(page.getByLabel('Title')).toHaveValue('Simple tomato soup');
    expect(asked).toBe('https://example.org/soup');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('heading', { name: 'Simple tomato soup' })).toBeVisible();
    await expectNoProblems(problems);
  });
});

test.describe('phone navigation', () => {
  test.use({ viewport: { width: 400, height: 800 }, timezoneId: 'UTC' });

  test('bottom tab bar opens the pages and Home closes them', async ({ page, problems }) => {
    await signIn(page, ADMIN);
    const bar = page.getByRole('navigation', { name: 'Full pages' });
    await expect(bar).toBeVisible();
    await bar.getByRole('button', { name: 'Recipes' }).click();
    await expect(page).toHaveURL(/[?&]p=recipes/);
    await bar.getByRole('button', { name: 'Home' }).click();
    await expect(page).not.toHaveURL(/[?&]p=/);
    await expectNoProblems(problems);
  });
});
