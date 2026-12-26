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

  test('a dragged card in the "Move it here" demo keeps its own layout, not the Filter button\'s', async ({ page }) => {
    // The dragged card used to get classList.add('fl') - also the Filter
    // button's class (display:flex, height:44px, a funnel icon via
    // :before) - so a plain `.fl` rule cascaded onto it mid-drag and it
    // visually fell apart. It's `dragging` now; this proves the dragged
    // clone never again picks up that unrelated layout, however it's
    // named in the future.
    await page.goto('/', { waitUntil: 'load' });
    await page.getByText('Move it here.').scrollIntoViewIfNeeded();
    await page.waitForTimeout(800);

    // The card flies into place via a scroll-driven animation and is
    // pointer-events:none mid-flight - nudge the scroll until it settles.
    const card = page.locator('.dup[data-u="You"] .d.y').first();
    for (let i = 0; i < 20; i++) {
      const pointerEvents = await card.evaluate((el) => getComputedStyle(el).pointerEvents);
      if (pointerEvents !== 'none') break;
      await page.mouse.wheel(0, 200);
      await page.waitForTimeout(200);
    }
    await expect(card).toBeVisible();
    const box = await card.boundingBox();
    if (!box) throw new Error('card has no bounding box');
    const startX = box.x + box.width / 2;
    const startY = box.y + box.height / 2;

    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX, startY + 30, { steps: 5 });

    const dragged = page.locator('#home > .d.dragging');
    await expect(dragged).toHaveCount(1);
    const style = await dragged.evaluate((el) => {
      const s = getComputedStyle(el);
      return { display: s.display, height: s.height, position: s.position };
    });
    expect(style.display).not.toBe('flex');
    expect(style.height).not.toBe('44px');
    expect(style.position).toBe('fixed');

    await page.mouse.up();
  });
});
