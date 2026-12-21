import { test, expect } from '../support/fixtures';
import { DEMO_STORAGE_STATE } from '../support/constants';

test.use({ storageState: DEMO_STORAGE_STATE });

// The OpenAI key is confirmed missing on Render (backend returns 503
// AI_UNAVAILABLE) - these assertions check the app degrades honestly
// rather than exercising live model output, which isn't available right
// now. See the final report for the infra note.
test.describe('AI assistant', () => {
  test('chat shows a clean unavailable message instead of crashing', async ({ page }) => {
    await page.goto('/app/ai', { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    await page.getByPlaceholder(/ask me to create tasks/i).fill('Break down: launch checklist');
    await page.getByLabel('Send message').click();
    await page.waitForTimeout(4000);
    await expect(page.getByText(/currently unavailable/i)).toBeVisible();
  });

  test('suggestions tab: shows suggestions with an "Add all to board" action, and an honest notice since AI is unavailable', async ({ page }) => {
    await page.goto('/app/ai', { waitUntil: 'load' });
    await page.waitForTimeout(1000);
    await page.getByRole('button', { name: 'Suggestions' }).click();
    await page.waitForTimeout(3000);
    await expect(page.getByRole('button', { name: /add all to board/i })).toBeVisible();
    await expect(page.getByText(/ai is currently unavailable/i)).toBeVisible();
  });

  test('insights tab: shows real, non-blank insights (rule-based, not OpenAI-gated)', async ({ page }) => {
    await page.goto('/app/ai', { waitUntil: 'load' });
    await page.waitForTimeout(1000);
    await page.getByRole('button', { name: 'Insights' }).click();
    await page.waitForTimeout(3000);
    // The insight card's title must not be blank (regression check for the
    // backend {message}-vs-frontend {title,description} shape mismatch).
    const firstCardTitle = page.locator('h3.font-heading').first();
    await expect(firstCardTitle).toBeVisible();
    expect((await firstCardTitle.textContent())?.trim().length || 0).toBeGreaterThan(0);
  });
});
