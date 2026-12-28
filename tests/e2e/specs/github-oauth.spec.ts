import { test, expect } from '../support/fixtures';
import { registerAccount, contextSignedInAs, createProject, type TestAccount } from '../support/accounts';

// Local by default - never the deployed site (same convention as every
// other spec in this suite).
const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';
const STANDIN_URL = process.env.GITHUB_STANDIN_URL || 'http://127.0.0.1:5556';
// The one fixed address for both flows (BUILD.md Phase 4 review point
// 1) - must be exactly what the backend's own FRONTEND_ORIGIN produces
// (see tests/e2e/README.md for the full launch recipe), since the
// stand-in refuses anything else just like a real registered Callback
// URL would.
const CALLBACK_URL = `${BASE_URL}/app/github`;

function uniqueKey(prefix: string): string {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 4)}`.toUpperCase().slice(0, 10);
}

async function mergeStandInWorld(patch: Record<string, unknown>): Promise<void> {
  const res = await fetch(`${STANDIN_URL}/__control__/merge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error(`stand-in merge failed: ${res.status} ${await res.text()}`);
}

let anna: TestAccount;

test.beforeAll(async () => {
  anna = await registerAccount('gh-oauth-anna');
  // Registered once for the whole file - every flow below lands on this
  // same fixed page, so there's only ever one value to register.
  await mergeStandInWorld({ registeredRedirectUri: CALLBACK_URL });
});

test.describe('GitHub OAuth through the one fixed callback (/app/github)', () => {
  test('O1: connect a project - click Connect, authorize, come back, pick a repo, connected', async ({ browser }) => {
    const projectKey = uniqueKey('GO');
    const project = await createProject(anna, `GitHub OAuth Connect ${Date.now()}`, projectKey);
    void project;
    const ghUserToken = `ghu_e2e-o1-${Date.now()}`;
    const installationId = Math.floor(Math.random() * 1_000_000) + 1;
    const repositoryId = Math.floor(Math.random() * 1_000_000_000) + 1;
    const repositoryFullName = `valex-e2e/${projectKey.toLowerCase()}-repo`;

    await mergeStandInWorld({
      authorizeFlow: { token: ghUserToken },
      users: { [ghUserToken]: { id: installationId + 1_000_000, login: 'o1-gh' } },
      userInstallations: { [ghUserToken]: [{ id: installationId, accountLogin: 'o1-org', appId: 1 }] },
      userInstallationRepos: { [`${ghUserToken}:${installationId}`]: [{ id: repositoryId, fullName: repositoryFullName }] },
    });

    const ctx = await contextSignedInAs(browser, anna, BASE_URL);
    try {
      const page = await ctx.newPage();
      await page.goto(`/app/board/${projectKey}`);

      await page.locator('#ghb').click();
      await expect(page.getByRole('heading', { name: 'Connect GitHub' })).toBeVisible();

      await Promise.all([page.waitForURL(/\/login\/oauth\/authorize/), page.getByRole('button', { name: 'Continue with GitHub' }).click()]);
      await expect(page.getByRole('heading', { name: 'Authorize this app' })).toBeVisible();

      // The router's navigate() normalizes the URL's path to lowercase
      // (routes.ts resolves case-insensitively), so the project key in
      // the address bar may not match the case it was created with.
      await Promise.all([page.waitForURL(new RegExp(`/app/board/${projectKey}$`, 'i')), page.getByTestId('authorize').click()]);

      // code/state never linger in the address bar once resolved (review point 1).
      expect(new URL(page.url()).search).toBe('');

      await expect(page.getByRole('heading', { name: 'Choose a repository' })).toBeVisible();
      await page.getByRole('button', { name: repositoryFullName }).click();

      await expect(page.getByText('Connected to')).toBeVisible();
      await expect(page.locator('.ghf')).toContainText(repositoryFullName);
    } finally {
      await ctx.close();
    }
  });

  test('O2: link a personal GitHub account from Settings', async ({ browser }) => {
    const user = await registerAccount('gh-oauth-o2');
    const ghUserToken = `ghu_e2e-o2-${Date.now()}`;
    // A unique GitHub identity per run, not a fixed one: once a run
    // links it, the backend correctly refuses to link that same GitHub
    // account to a second valex user (409), which a repeat run would
    // otherwise hit.
    const ghLogin = `o2-gh-${Date.now()}`;
    await mergeStandInWorld({
      authorizeFlow: { token: ghUserToken },
      // githubUserId is a 32-bit column - Date.now() itself overflows it.
      users: { [ghUserToken]: { id: Math.floor(Math.random() * 1_000_000_000) + 1, login: ghLogin } },
    });

    const ctx = await contextSignedInAs(browser, user, BASE_URL);
    try {
      const page = await ctx.newPage();
      await page.goto('/app/settings');
      await page.getByRole('tab', { name: 'Account' }).click();

      await Promise.all([page.waitForURL(/\/login\/oauth\/authorize/), page.getByRole('button', { name: 'Link your GitHub account' }).click()]);
      await Promise.all([page.waitForURL(/\/app\/settings$/), page.getByTestId('authorize').click()]);

      expect(new URL(page.url()).search).toBe('');
      // "Linked to @o2-gh" appears twice - the toast and the Account
      // tab's own status line - so match the more specific one.
      await expect(page.locator('b', { hasText: `@${ghLogin}` })).toBeVisible();
    } finally {
      await ctx.close();
    }
  });

  test('O3: cancelling on GitHub shows a clear message and a way back, without connecting anything', async ({ browser }) => {
    const projectKey = uniqueKey('GC');
    await createProject(anna, `GitHub OAuth Cancel ${Date.now()}`, projectKey);

    const ctx = await contextSignedInAs(browser, anna, BASE_URL);
    try {
      const page = await ctx.newPage();
      await page.goto(`/app/board/${projectKey}`);

      await page.locator('#ghb').click();
      await Promise.all([page.waitForURL(/\/login\/oauth\/authorize/), page.getByRole('button', { name: 'Continue with GitHub' }).click()]);

      await Promise.all([page.waitForURL(new RegExp(`/app/board/${projectKey}$`, 'i')), page.getByTestId('cancel').click()]);
      expect(new URL(page.url()).search).toBe('');

      await expect(page.getByText('You cancelled connecting GitHub.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Back' })).toBeVisible();
    } finally {
      await ctx.close();
    }
  });
});
