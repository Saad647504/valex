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

  // Demo sandboxes get a 5-request lifetime cap on OpenAI-backed routes
  // (chat/suggest-tasks/analyze-task - NOT insights, which is rule-based).
  // The quota check runs before the OpenAI call itself, so it's exercised
  // here even with no key configured. Kept last in this file since it
  // exhausts the shared demo account's quota for the rest of the run.
  test('AI rate limit: demo sandbox is capped and shows a clean message', async ({ page }) => {
    await page.goto('/app/ai', { waitUntil: 'load' });
    await page.waitForTimeout(800);
    const token = await page.evaluate(() => localStorage.getItem('auth_token'));
    const backendUrl = process.env.BACKEND_URL || 'https://valex-backend-n3w0.onrender.com';

    // Robust to however much quota earlier tests in this file already used -
    // drive real calls until the 429 shows up, rather than assuming an
    // exact remaining count.
    let limitBody: any = null;
    for (let i = 0; i < 8 && !limitBody; i++) {
      const result = await page.evaluate(async ([url, tok]) => {
        const res = await fetch(`${url}/api/ai/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` },
          body: JSON.stringify({ message: 'hi' }),
        });
        return { status: res.status, body: await res.json().catch(() => ({})) };
      }, [backendUrl, token] as const);
      if (result.status === 429) limitBody = result.body;
    }

    expect(limitBody).toBeTruthy();
    expect(limitBody.error).toBe('AI_LIMIT_REACHED');
    expect(limitBody.message).toMatch(/demo sandbox/i);

    // The real chat UI shows this cleanly too - not a generic crash or the
    // unrelated "AI unavailable" outage message.
    await page.getByPlaceholder(/ask me to create tasks/i).fill('one more try');
    await page.getByLabel('Send message').click();
    await page.waitForTimeout(2000);
    await expect(page.getByText(/demo sandbox/i)).toBeVisible();
  });
});
