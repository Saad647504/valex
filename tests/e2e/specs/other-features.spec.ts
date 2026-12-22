import { test, expect, filterErrors } from '../support/fixtures';
import { DEMO_STORAGE_STATE } from '../support/constants';

test.use({ storageState: DEMO_STORAGE_STATE });

// Search/People/Colleagues/Notifications now live at their own /app/*
// routes, reachable from the app shell's top bar (search/bell/people
// icons, see AppTopBar) - the old pre-sidebar "/" dashboard nav that used
// to host these has been retired.
test.describe('Search, People, Colleagues, Notifications (app shell)', () => {
  test('global search is reachable from the top bar and runs a query', async ({ page, consoleErrors }) => {
    await page.goto('/app/board', { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    await page.getByRole('link', { name: 'Search', exact: true }).click();
    await page.waitForURL('**/app/search', { timeout: 15000 });
    await expect(page.getByText('Global Search')).toBeVisible();
    await page.getByPlaceholder(/search tasks, projects, people/i).fill('Product');
    await page.waitForTimeout(1500);
    expect(filterErrors(consoleErrors, [/Failed to fetch/i])).toEqual([]);
  });

  test('people page is reachable from the top bar', async ({ page }) => {
    await page.goto('/app/board', { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    await page.getByRole('link', { name: 'People', exact: true }).click();
    await page.waitForURL('**/app/people', { timeout: 15000 });
    // Scoped to the page heading - an unscoped text match also matches the
    // route announcer's "Find People – Valex" live region.
    await expect(page.getByRole('heading', { name: 'Find People', exact: true })).toBeVisible();
  });

  test('notifications page is reachable from the top bar', async ({ page }) => {
    await page.goto('/app/board', { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    await page.getByRole('link', { name: 'Notifications', exact: true }).click();
    await page.waitForURL('**/app/notifications', { timeout: 15000 });
    await expect(page.getByText('Notifications', { exact: true }).first()).toBeVisible();
  });

  test('colleagues page is reachable from the People page', async ({ page }) => {
    await page.goto('/app/people', { waitUntil: 'load' });
    await page.waitForTimeout(1200);
    await page.getByRole('button', { name: /colleagues/i }).first().click();
    await page.waitForURL('**/app/colleagues', { timeout: 15000 });
    await expect(page.getByText('Team Colleagues')).toBeVisible();
  });

  test('top bar icons are not present on the logged-out landing page', async ({ page }) => {
    await page.goto('/', { waitUntil: 'load' });
    await page.waitForTimeout(1000);
    await expect(page.getByRole('link', { name: 'Search', exact: true })).toHaveCount(0);
  });
});
