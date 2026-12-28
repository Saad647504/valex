import { test, expect } from '../support/fixtures';
import { sharedAccounts, contextSignedInAs, createProject, type TestAccount } from '../support/accounts';

const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';
const uniqueKey = () => `D${Date.now().toString(36)}`.toUpperCase().slice(0, 10);

let anna: TestAccount;

test.beforeAll(async () => {
  anna = (await sharedAccounts()).anna;
});

test.describe('small details a visitor notices', () => {
  test('the login card starts in the email field and offers the demo', async ({ page }) => {
    await page.goto('/', { waitUntil: 'load' });
    await page.locator('[data-login]').first().click();
    const dialog = page.locator('dialog#lg');
    await expect(dialog.locator('input[name="email"]')).toBeFocused();
    await expect(dialog.getByRole('button', { name: 'Try the demo' })).toHaveCSS('opacity', '1');
    await dialog.getByRole('button', { name: 'Try the demo' }).click();
    await page.waitForURL('**/app/board');
  });

  test('right after logging in, Settings shows the account, not the demo person', async ({ page }) => {
    await createProject(anna, `Details ${Date.now()}`, uniqueKey());
    await page.goto('/', { waitUntil: 'load' });
    await page.locator('[data-login]').first().click();
    const dialog = page.locator('dialog#lg');
    await dialog.locator('input[name="email"]').fill(anna.email);
    await dialog.locator('input[name="password"]').fill(anna.password);
    await dialog.getByRole('button', { name: /^log in$/i }).click();
    await page.waitForURL('**/app/board');
    await expect(page.locator('#board')).toBeVisible();
    await page.locator('[data-go="settings"]').click();
    await expect(page.locator('#p-settings').getByLabel('Email')).toHaveValue(anna.email);
  });

  test('signed in, the home page never offers to log in', async ({ browser }) => {
    const ctx = await contextSignedInAs(browser, anna, BASE_URL);
    try {
      const page = await ctx.newPage();
      await page.goto('/');
      await expect(page.getByRole('button', { name: 'Open my board' }).first()).toBeVisible();
      await expect(page.locator('[data-login]:visible')).toHaveCount(0);
    } finally {
      await ctx.close();
    }
  });
});
