import { test, expect } from '../support/fixtures';
import { DEMO_STORAGE_STATE } from '../support/constants';

test.describe('Real-time sync', () => {
  test('a task created in one browser context appears in another (same board, same account)', async ({ browser }) => {
    const contextA = await browser.newContext({ storageState: DEMO_STORAGE_STATE });
    const contextB = await browser.newContext({ storageState: DEMO_STORAGE_STATE });
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();

    try {
      await pageA.goto('/app/board', { waitUntil: 'load' });
      await pageA.waitForTimeout(1500);
      await pageA.getByText('Product Launch').click();
      await pageA.waitForURL('**/app/board/*', { timeout: 15000 });
      const projectUrl = pageA.url();

      await pageB.goto(projectUrl, { waitUntil: 'load' });
      await pageB.waitForTimeout(2000);

      const title = `Realtime E2E ${Date.now()}`;
      await pageA.locator('button[aria-label^="Add task to"]').first().click();
      await pageA.waitForTimeout(400);
      await pageA.locator('input[placeholder="Task title (optional)"]').fill(title);
      await pageA.getByRole('button', { name: /^create task$/i }).click();
      await pageA.waitForTimeout(1000);

      // Give the socket broadcast a moment, then check the second context
      // picked it up without a manual reload.
      await expect(pageB.getByText(title)).toBeVisible({ timeout: 10000 });

      // Clean up the task we created.
      const card = pageA.locator('h3', { hasText: title }).first()
        .locator('xpath=ancestor::div[contains(@class,"rounded-card")][1]');
      await card.hover();
      await card.getByLabel('Delete task').click();
      await pageA.waitForTimeout(300);
      await pageA.getByRole('button', { name: /^delete$/i }).click();
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });
});
