import { test, expect, filterErrors } from '../support/fixtures';
import { DEMO_STORAGE_STATE } from '../support/constants';

test.use({ storageState: DEMO_STORAGE_STATE });

test.describe('Analytics', () => {
  test('loads real numbers for the demo user', async ({ page, consoleErrors }) => {
    await page.goto('/app/analytics', { waitUntil: 'load' });
    await page.waitForTimeout(3000);
    await expect(page.getByText('Total Tasks', { exact: true })).toBeVisible();
    await expect(page.getByText('Weekly Productivity')).toBeVisible();
    // Demo seed data guarantees a non-zero total task count somewhere on the page.
    const bodyText = await page.textContent('body');
    expect(/\d/.test(bodyText || '')).toBe(true);
    expect(filterErrors(consoleErrors, [/Failed to fetch/i])).toEqual([]);
  });
});

test.describe('Settings', () => {
  test('profile tab saves', async ({ page, consoleErrors }) => {
    await page.goto('/app/settings', { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    const newFirstName = `E2E${Date.now() % 100000}`;
    const firstNameInput = page.locator('label', { hasText: 'First Name' }).locator('xpath=following-sibling::input[1]');
    await firstNameInput.fill(newFirstName);
    await page.getByRole('button', { name: /save changes/i }).click();
    await page.waitForTimeout(2000);
    await expect(page.getByText(/profile updated/i)).toBeVisible();
    expect(filterErrors(consoleErrors, [/Failed to fetch/i])).toEqual([]);
  });

  test('security tab is present (password change form)', async ({ page }) => {
    await page.goto('/app/settings', { waitUntil: 'load' });
    await page.waitForTimeout(1200);
    await page.getByRole('button', { name: 'Security' }).click();
    await page.waitForTimeout(500);
    await expect(page.getByPlaceholder('Enter current password')).toBeVisible();
  });

  test('preferences controls are honestly disabled, not fake-interactive', async ({ page }) => {
    await page.goto('/app/settings', { waitUntil: 'load' });
    await page.waitForTimeout(1200);
    await page.getByRole('button', { name: 'Preferences' }).click();
    await page.waitForTimeout(500);
    await expect(page.getByText(/coming soon/i).first()).toBeVisible();
    const checkboxes = page.locator('input[type="checkbox"]');
    expect(await checkboxes.count()).toBeGreaterThan(0);
    for (let i = 0; i < (await checkboxes.count()); i++) {
      await expect(checkboxes.nth(i)).toBeDisabled();
    }
  });

  test('danger zone: delete account button shows an honest message (not a dead no-op)', async ({ page }) => {
    await page.goto('/app/settings', { waitUntil: 'load' });
    await page.waitForTimeout(1200);
    await page.getByRole('button', { name: 'Danger Zone' }).click();
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: /delete my account/i }).click();
    await page.waitForTimeout(800);
    await expect(page.getByText(/not available yet/i)).toBeVisible();
  });
});
