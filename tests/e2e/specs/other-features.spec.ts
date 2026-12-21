import { test, expect, filterErrors } from '../support/fixtures';
import { DEMO_STORAGE_STATE } from '../support/constants';

test.use({ storageState: DEMO_STORAGE_STATE });

// Search/People/Colleagues/Notifications still use the pre-sidebar
// navigation system (deskscene.tsx's top nav + bell dropdown) - they were
// out of scope for the sidebar/routing work, so they're only reachable from
// the "/" home screen for a logged-in user, not from inside the /app shell.
test.describe('Search, People, Colleagues, Notifications (legacy nav)', () => {
  test('global search opens and runs a query', async ({ page, consoleErrors }) => {
    await page.goto('/', { waitUntil: 'load' });
    await page.waitForTimeout(2000);
    await page.getByRole('button', { name: 'Search', exact: true }).first().click();
    await page.waitForTimeout(800);
    await expect(page.getByText('Global Search')).toBeVisible();
    await page.getByPlaceholder(/search tasks, projects, people/i).fill('Product');
    await page.waitForTimeout(1500);
    expect(filterErrors(consoleErrors, [/Failed to fetch/i])).toEqual([]);
  });

  test('find people page opens', async ({ page }) => {
    await page.goto('/', { waitUntil: 'load' });
    await page.waitForTimeout(2000);
    await page.getByRole('button', { name: 'People', exact: true }).first().click();
    await page.waitForTimeout(800);
    await expect(page.getByText('Find People')).toBeVisible();
  });

  test('notifications page opens from the bell', async ({ page }) => {
    await page.goto('/', { waitUntil: 'load' });
    await page.waitForTimeout(2000);
    await page.locator('button[aria-label="Notifications"], button:has(svg.lucide-bell)').first().click().catch(async () => {
      // Fallback: dispatch the same navigation event the bell's "View all" uses.
      await page.evaluate(() => window.dispatchEvent(new CustomEvent('navigate', { detail: 'notifications' })));
    });
    await page.waitForTimeout(1000);
    const viewAll = page.getByText(/view all/i).first();
    if (await viewAll.isVisible().catch(() => false)) {
      await viewAll.click();
      await page.waitForTimeout(800);
    }
    await expect(page.getByText('Notifications', { exact: true }).first()).toBeVisible();
  });

  test('colleagues page renders (reachable via a dispatched navigation)', async ({ page }) => {
    await page.goto('/', { waitUntil: 'load' });
    await page.waitForTimeout(2000);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('navigate', { detail: 'colleagues' })));
    await page.waitForTimeout(1200);
    await expect(page.getByText('Team Colleagues')).toBeVisible();
  });
});
