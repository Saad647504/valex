import { test, expect, filterErrors } from '../support/fixtures';
import { trackUser } from '../support/cleanup-tracker';

async function openSignup(page: import('@playwright/test').Page) {
  await page.goto('/', { waitUntil: 'load' });
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: 'Log in', exact: true }).first().click();
  await page.waitForTimeout(500);
  await page.getByText(/create one/i).click();
  await page.waitForTimeout(500);
}

test.describe('Auth', () => {
  test('sign up with a new email: success lands in the app', async ({ page, consoleErrors }) => {
    await openSignup(page);

    const ts = Date.now();
    const email = `e2e-signup-${ts}@valex-test.local`;
    await page.getByPlaceholder('Jane', { exact: true }).fill('E2E');
    await page.getByPlaceholder('Doe', { exact: true }).fill('Signup');
    await page.getByPlaceholder('jane@example.com').fill(email);
    await page.getByPlaceholder('janedoe').fill(`e2esignup${ts}`);
    await page.getByPlaceholder('Create a password').fill('TestPass123!');
    await page.getByPlaceholder('Confirm your password').fill('TestPass123!');
    await page.getByRole('button', { name: /create account/i }).click();

    await page.waitForURL('**/app/board', { timeout: 20000 });
    expect(page.url()).toContain('/app/board');
    expect(filterErrors(consoleErrors, [/Failed to fetch/i])).toEqual([]);

    trackUser(undefined, email);
  });

  test('sign up: validation errors show clearly (mismatched passwords)', async ({ page }) => {
    await openSignup(page);
    const ts = Date.now();
    await page.getByPlaceholder('Jane', { exact: true }).fill('Bad');
    await page.getByPlaceholder('Doe', { exact: true }).fill('Pass');
    await page.getByPlaceholder('jane@example.com').fill(`e2e-badpass-${ts}@valex-test.local`);
    await page.getByPlaceholder('janedoe').fill(`e2ebadpass${ts}`);
    await page.getByPlaceholder('Create a password').fill('TestPass123!');
    await page.getByPlaceholder('Confirm your password').fill('DoesNotMatch!');
    await page.getByRole('button', { name: /create account/i }).click();
    await page.waitForTimeout(1000);
    await expect(page.getByText(/passwords do not match/i)).toBeVisible();
    expect(page.url()).not.toContain('/app/board');
  });

  test('sign up: duplicate email shows a clear message, not a crash', async ({ page, consoleErrors }) => {
    // First registration to collide with.
    const ts = Date.now();
    const email = `e2e-dup-${ts}@valex-test.local`;
    await openSignup(page);
    await page.getByPlaceholder('Jane', { exact: true }).fill('First');
    await page.getByPlaceholder('Doe', { exact: true }).fill('User');
    await page.getByPlaceholder('jane@example.com').fill(email);
    await page.getByPlaceholder('janedoe').fill(`e2edup1${ts}`);
    await page.getByPlaceholder('Create a password').fill('TestPass123!');
    await page.getByPlaceholder('Confirm your password').fill('TestPass123!');
    await page.getByRole('button', { name: /create account/i }).click();
    await page.waitForURL('**/app/board', { timeout: 20000 });
    trackUser(undefined, email);

    // Log out, then try to register the same email again. A logged-in
    // session now redirects "/" straight to /app/board (see app/page.tsx),
    // so logging out via the sidebar first is required to reach the
    // signup form again, not just belt-and-suspenders.
    await page.locator('aside button[aria-label="Sign out"]').click();
    await page.waitForTimeout(1000);
    await openSignup(page);
    await page.getByPlaceholder('Jane', { exact: true }).fill('Second');
    await page.getByPlaceholder('Doe', { exact: true }).fill('User');
    await page.getByPlaceholder('jane@example.com').fill(email);
    await page.getByPlaceholder('janedoe').fill(`e2edup2${ts}`);
    await page.getByPlaceholder('Create a password').fill('TestPass123!');
    await page.getByPlaceholder('Confirm your password').fill('TestPass123!');
    await page.getByRole('button', { name: /create account/i }).click();
    await page.waitForTimeout(2000);

    expect(page.url()).not.toContain('/app/board');
    await expect(page.getByText(/already exists/i)).toBeVisible();
    // The app's own code must not log this as a console error (that's the
    // fix this covers - see api.ts's 4xx/5xx split). Chrome itself still logs
    // "Failed to load resource: ... 409" for any non-2xx response regardless
    // of app code - that's browser-injected, not an app defect, so it's
    // filtered here rather than chased as a bug.
    expect(filterErrors(consoleErrors, [/Failed to fetch/i, /Failed to load resource.*40[19]/i])).toEqual([]);
  });

  test('log in: wrong password shows a clear message', async ({ page, consoleErrors }) => {
    await page.goto('/', { waitUntil: 'load' });
    await page.waitForTimeout(1200);
    await page.getByRole('button', { name: 'Log in', exact: true }).first().click();
    await page.waitForTimeout(500);
    await page.getByPlaceholder('you@example.com').fill('nobody-at-all@valex-test.local');
    await page.getByPlaceholder('Enter your password').fill('WrongPassword123!');
    await page.getByRole('button', { name: /^sign in$/i }).click();
    await page.waitForTimeout(1500);
    await expect(page.getByText(/could not sign in|invalid email or password/i)).toBeVisible();
    expect(page.url()).not.toContain('/app/board');
    expect(filterErrors(consoleErrors, [/Failed to fetch/i, /Failed to load resource.*40[19]/i])).toEqual([]);
  });

  test('log in, logout, session persists on refresh, protected route redirects when logged out', async ({ page }) => {
    // Register a fresh account to log in with (avoids depending on test order).
    const ts = Date.now();
    const email = `e2e-session-${ts}@valex-test.local`;
    await openSignup(page);
    await page.getByPlaceholder('Jane', { exact: true }).fill('Session');
    await page.getByPlaceholder('Doe', { exact: true }).fill('Test');
    await page.getByPlaceholder('jane@example.com').fill(email);
    await page.getByPlaceholder('janedoe').fill(`e2esession${ts}`);
    await page.getByPlaceholder('Create a password').fill('TestPass123!');
    await page.getByPlaceholder('Confirm your password').fill('TestPass123!');
    await page.getByRole('button', { name: /create account/i }).click();
    await page.waitForURL('**/app/board', { timeout: 20000 });
    trackUser(undefined, email);

    // Refresh - session should persist (still on /app/board, not bounced to login).
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(1500);
    expect(page.url()).toContain('/app/board');
    await expect(page.locator('aside')).toBeVisible();

    // Log out via the sidebar.
    await page.locator('aside button[aria-label="Sign out"]').click();
    await page.waitForTimeout(1500);
    expect(page.url()).not.toContain('/app/board');

    // Protected route redirects to landing when logged out.
    await page.goto('/app/focus', { waitUntil: 'load' });
    await page.waitForTimeout(2000);
    expect(page.url()).not.toContain('/app/focus');
  });

  test('try demo: fresh sandbox, demo banner shows', async ({ page }) => {
    await page.goto('/', { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    await page.getByRole('button', { name: /try demo/i }).first().click();
    await page.waitForURL('**/app/board', { timeout: 30000 });
    await page.waitForTimeout(1000);
    await expect(page.getByText(/demo.*changes reset after 24h/i)).toBeVisible();
  });
});
