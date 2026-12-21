import { test, expect, filterErrors } from '../support/fixtures';
import { DEMO_STORAGE_STATE } from '../support/constants';

test.use({ storageState: DEMO_STORAGE_STATE });

test.describe('Focus timer (tied to a task)', () => {
  test('start, pause, resume, and mark a session done', async ({ page, consoleErrors }) => {
    await page.goto('/app/focus', { waitUntil: 'load' });
    await page.waitForTimeout(1500);

    // Project selection step (first visit with no project in context).
    const productLaunch = page.getByText('Product Launch', { exact: false }).first();
    if (await productLaunch.isVisible().catch(() => false)) {
      await productLaunch.click();
      await page.waitForTimeout(1500);
    }

    // Task selection step - pick the first task row.
    const taskRow = page.locator('h3').first();
    await expect(taskRow).toBeVisible({ timeout: 10000 });
    const taskTitle = (await taskRow.textContent())?.trim();
    await taskRow.click();
    await page.waitForTimeout(1000);

    // Timer interface.
    await expect(page.getByRole('button', { name: /start timer/i })).toBeVisible();
    if (taskTitle) await expect(page.getByText(taskTitle)).toBeVisible();

    await page.getByRole('button', { name: /start timer/i }).click();
    await page.waitForTimeout(1500);
    await expect(page.getByRole('button', { name: /^pause$/i })).toBeVisible();

    await page.getByRole('button', { name: /^pause$/i }).click();
    await page.waitForTimeout(500);
    await expect(page.getByRole('button', { name: /^resume$/i })).toBeVisible();

    await page.getByRole('button', { name: /^resume$/i }).click();
    await page.waitForTimeout(500);

    await page.getByRole('button', { name: /mark done/i }).click();
    await page.waitForTimeout(2000);
    // Completion state shows "Session Complete" / "Mark Complete" per
    // FocusTimer's completion modal.
    await expect(page.getByText(/session complete/i)).toBeVisible();

    expect(filterErrors(consoleErrors, [/Failed to fetch/i])).toEqual([]);
  });
});
