import type { Page } from '@playwright/test';
import { ADMIN, expect, expectNoProblems, test } from './fixtures';

// Pantry flow: stock something at home, then the basket takes it off what needs buying ("At home").
async function signIn(page: Page, user: { name: string; password: string }): Promise<void> {
  await page.goto('/');
  await page.getByLabel('Name').fill(user.name);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: `Account menu for ${user.name}` })).toBeVisible();
}

const open = async (page: Page, module: string): Promise<void> => {
  await page.goto(`/?${new URLSearchParams({ p: module }).toString()}`);
};

for (const { label, size } of [
  { label: 'desktop', size: { width: 1280, height: 900 } },
  { label: 'phone', size: { width: 360, height: 800 } },
] as const) {
  test.describe(`pantry on ${label}`, () => {
    test.describe.configure({ mode: 'serial' });
    test.use({ viewport: size, timezoneId: 'UTC' });
    const item = `Quinoa${label}${Date.now()}`;

    test('add an item to the pantry, adjust it', async ({ page, problems }) => {
      await signIn(page, ADMIN);
      await open(page, 'pantry');
      await page.getByLabel('Add item').fill(`500 g ${item}`);
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      const row = page.locator('[data-item]').filter({ hasText: item });
      await expect(row).toContainText('500 g');
      await row.getByRole('button', { name: `More ${item}` }).click();
      await expect(row).toContainText('600 g');
      await expectNoProblems(problems);
    });

    test('the basket shows a covered need under "At home"', async ({ page, problems }) => {
      await signIn(page, ADMIN);
      await open(page, 'basket');
      await page.getByLabel('Add item').fill(`300 g ${item}`);
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      await expect(page.getByRole('checkbox', { name: new RegExp(item) })).toHaveCount(0);
      await page.getByRole('button', { name: /^At home \(/ }).click();
      const covered = page.getByRole('checkbox', { name: new RegExp(`300 g ${item}`) });
      await expect(covered).toBeVisible();
      await expect(covered.locator('xpath=ancestor::div[contains(@class,"row")][1]')).toContainText('have 600 g');
      await expectNoProblems(problems);
    });
  });
}
