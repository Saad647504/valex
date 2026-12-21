import { test, expect, filterErrors } from '../support/fixtures';
import { DEMO_STORAGE_STATE } from '../support/constants';

test.use({ storageState: DEMO_STORAGE_STATE });

const ITEMS: Array<[string, string]> = [
  ['Board', '/app/board'],
  ['Focus', '/app/focus'],
  ['Notes', '/app/notes'],
  ['AI', '/app/ai'],
  ['Analytics', '/app/analytics'],
  ['Settings', '/app/settings'],
];

test.describe('App sidebar', () => {
  test('every item opens its page with the right active state', async ({ page, consoleErrors }) => {
    await page.goto('/app/board', { waitUntil: 'load' });
    await page.waitForTimeout(1500);

    for (const [label, path] of ITEMS) {
      const link = page.locator('aside nav a', { hasText: label }).first();
      await link.click();
      await page.waitForTimeout(1200);
      expect(page.url(), `clicking "${label}"`).toContain(path);
      // Active item is amber-highlighted (bg-cta/15 text-cta class pairing).
      await expect(link).toHaveClass(/text-cta/);
    }
    expect(filterErrors(consoleErrors, [/Failed to fetch/i])).toEqual([]);
  });

  test('back button (browser) works across sidebar navigation', async ({ page }) => {
    await page.goto('/app/board', { waitUntil: 'load' });
    await page.waitForTimeout(1200);
    await page.locator('aside nav a', { hasText: 'Notes' }).first().click();
    await page.waitForTimeout(1200);
    await page.locator('aside nav a', { hasText: 'AI' }).first().click();
    await page.waitForTimeout(1200);
    await page.goBack();
    await page.waitForTimeout(1000);
    expect(page.url()).toContain('/app/notes');
    await page.goBack();
    await page.waitForTimeout(1000);
    expect(page.url()).toContain('/app/board');
  });

  test('keyboard shortcuts B/F/N/I/A jump to the matching page', async ({ page }) => {
    await page.goto('/app/board', { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    // Make sure focus is on the page body, not trapped in an input/button,
    // before relying on the shortcut handler's window-level keydown listener.
    await page.locator('aside').click({ position: { x: 5, y: 5 } });
    for (const [key, path] of [
      ['f', '/app/focus'],
      ['n', '/app/notes'],
      ['i', '/app/ai'],
      ['a', '/app/analytics'],
      ['b', '/app/board'],
    ] as const) {
      await page.keyboard.press(key);
      await page.waitForTimeout(1500);
      expect(page.url(), `shortcut "${key}"`).toContain(path);
    }
  });

  test('sidebar is hidden and a bottom tab bar appears on mobile', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'single-browser check');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/app/board', { waitUntil: 'load' });
    await page.waitForTimeout(1200);
    await expect(page.locator('aside')).not.toBeVisible();
    await expect(page.locator('nav.fixed.bottom-0')).toBeVisible();
    expect(await page.locator('nav.fixed.bottom-0 a').count()).toBe(6);
  });
});
