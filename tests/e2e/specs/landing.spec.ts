import { test, expect, filterErrors } from '../support/fixtures';

test.describe('Landing page', () => {
  test('loads with correct title and no console errors', async ({ page, consoleErrors }) => {
    await page.goto('/', { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    await expect(page).toHaveTitle(/Valex/);
    expect(filterErrors(consoleErrors)).toEqual([]);
  });

  test('nav scroll links jump to their sections', async ({ page }) => {
    await page.goto('/', { waitUntil: 'load' });
    await page.waitForTimeout(1500);

    for (const [label, id] of [
      ['Real-time', 'features'],
      ['Features', 'features-bento'],
      ['Built with', 'built-with'],
    ] as const) {
      await page.getByRole('button', { name: label, exact: true }).first().click();
      await page.waitForTimeout(700);
      const inView = await page.evaluate((elId) => {
        const el = document.getElementById(elId);
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return r.top < window.innerHeight && r.bottom > 0;
      }, id);
      expect(inView, `#${id} should be in view after clicking "${label}"`).toBe(true);
    }
  });

  test('GitHub links point to the real repo', async ({ page }) => {
    await page.goto('/', { waitUntil: 'load' });
    await page.waitForTimeout(1000);
    const links = page.locator('a[href*="github.com/Saad647504/valex"]');
    expect(await links.count()).toBeGreaterThan(0);
  });

  test('Get started section has working Try demo + GitHub CTAs', async ({ page }) => {
    await page.goto('/', { waitUntil: 'load' });
    await page.getByText('Start a board in seconds.').scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await expect(page.getByRole('button', { name: /try demo/i }).last()).toBeVisible();
    await expect(page.getByRole('link', { name: /view on github/i })).toHaveAttribute('href', /github\.com\/Saad647504\/valex/);
  });

  test('footer renders with GitHub + credit', async ({ page }) => {
    await page.goto('/', { waitUntil: 'load' });
    await page.locator('footer').scrollIntoViewIfNeeded();
    await expect(page.locator('footer', { hasText: 'VALEX' })).toBeVisible();
    await expect(page.locator('footer')).toContainText('Built by Saad Bachaoui');
  });

  test('Log in opens the login form', async ({ page }) => {
    await page.goto('/', { waitUntil: 'load' });
    await page.waitForTimeout(1000);
    await page.getByRole('button', { name: 'Log in', exact: true }).first().click();
    await page.waitForTimeout(500);
    await expect(page.getByText('Welcome back')).toBeVisible();
  });

  test('hovering a desk object reveals its caption (desktop hover takeover)', async ({ page }) => {
    await page.goto('/', { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    const focusObject = page.locator('[aria-label*="Focus Timer" i]').first();
    // Scoped to the object's own button - the plain, unscoped text match
    // also matches the unrelated "Stay in the zone" tile further down the
    // page in the features-bento section, which is always in the DOM.
    const caption = focusObject.getByText('Stay in the zone');
    await expect(caption).not.toBeAttached();
    await focusObject.hover();
    // The hover caption shows the object's headline ("Stay in the zone") and
    // an "Open" link - the aria-label's own description text only appears
    // in the (hidden-at-this-viewport) mobile card list, not this caption.
    await expect(caption).toBeVisible();
    await expect(focusObject.getByText('Open', { exact: true })).toBeVisible();
  });

  const DESK_OBJECTS: Array<[string, string]> = [
    ['Focus Timer', '/app/focus'],
    ['Project Board', '/app/board'],
    ['Notes', '/app/notes'],
    ['AI Assistant', '/app/ai'],
    ['Analytics', '/app/analytics'],
  ];

  for (const [label, expectedPath] of DESK_OBJECTS) {
    test(`clicking the "${label}" desk object starts a demo session and opens ${expectedPath}`, async ({ page, consoleErrors }) => {
      await page.goto('/', { waitUntil: 'load' });
      await page.waitForTimeout(1500);
      await page.locator(`[aria-label*="${label}" i]`).first().click();
      await page.waitForURL(`**${expectedPath}`, { timeout: 30000 });
      expect(page.url()).toContain(expectedPath);
      expect(filterErrors(consoleErrors, [/Failed to fetch/i])).toEqual([]);
    });
  }
});
