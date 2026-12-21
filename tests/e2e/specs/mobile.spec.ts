import { test, expect, filterErrors } from '../support/fixtures';
import { DEMO_STORAGE_STATE } from '../support/constants';

async function noOverflow(page: import('@playwright/test').Page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
}

test.describe('Mobile (390px)', () => {
  test('landing has no horizontal scroll at any scroll position', async ({ page }) => {
    await page.goto('/', { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    expect(await noOverflow(page)).toBe(true);
    for (const frac of [0.25, 0.5, 0.75, 1]) {
      await page.evaluate((f) => window.scrollTo(0, document.body.scrollHeight * f), frac);
      await page.waitForTimeout(500);
      expect(await noOverflow(page)).toBe(true);
    }
  });

  test('demo flow works on mobile and lands on the board with no overlap', async ({ page, consoleErrors }) => {
    await page.goto('/', { waitUntil: 'load' });
    await page.waitForTimeout(2000);
    await page.getByRole('button', { name: /try demo/i }).first().click();
    await page.waitForURL('**/app/board', { timeout: 30000 });
    await page.waitForTimeout(1500);
    expect(await noOverflow(page)).toBe(true);
    expect(filterErrors(consoleErrors, [/Failed to fetch/i])).toEqual([]);
  });

  test.describe('authenticated app screens', () => {
    test.use({ storageState: DEMO_STORAGE_STATE });

    for (const path of ['/app/board', '/app/focus', '/app/notes', '/app/ai', '/app/analytics', '/app/settings']) {
      test(`${path}: no overflow, bottom tab bar visible, sidebar hidden`, async ({ page }) => {
        await page.goto(path, { waitUntil: 'load' });
        await page.waitForTimeout(1800);
        expect(await noOverflow(page), path).toBe(true);
        await expect(page.locator('aside')).not.toBeVisible();
        await expect(page.locator('nav.fixed.bottom-0')).toBeVisible();
      });
    }

    test('bottom tab bar navigation works without overlap from the demo banner', async ({ page }) => {
      await page.goto('/app/board', { waitUntil: 'load' });
      await page.waitForTimeout(1500);
      for (const label of ['Focus', 'Notes', 'AI', 'Analytics', 'Settings', 'Board']) {
        await page.locator('nav.fixed.bottom-0 a', { hasText: label }).first().click();
        await page.waitForTimeout(1500);
      }
    });
  });
});
