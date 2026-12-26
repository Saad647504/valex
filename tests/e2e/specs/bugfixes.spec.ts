import { test, expect } from '../support/fixtures';
import {
  sharedAccounts,
  registerAccount,
  contextSignedInAs,
  createProject,
  inviteByEmail,
  acceptInviteByToken,
  type TestAccount,
} from '../support/accounts';

const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';

// Shared across every spec file in this directory (support/accounts.ts'
// sharedAccounts()), not registered fresh per file - stays well under
// POST /api/auth/register's 10-per-15-minutes-per-IP limit.
let anna: TestAccount;
let ben: TestAccount;

test.beforeAll(async () => {
  const pool = await sharedAccounts();
  anna = pool.anna;
  ben = pool.ben;
});

function uniqueKey(prefix: string): string {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 4)}`.toUpperCase().slice(0, 10);
}

test.describe('A1: project keys are unique per owner, not worldwide', () => {
  test("Ben's own project and Anna's project sharing the same key never mix up tasks", async ({ browser }) => {
    // Anna owns a project keyed "FT". Ben separately owns his own,
    // unrelated project - also keyed "FT" (allowed: keys are unique per
    // owner). Anna invites Ben into hers, so Ben ends up with two
    // projects that display the same key - one his own, one shared.
    const sharedKey = uniqueKey('FT');
    const annaProjectName = `Anna's Project ${Date.now()}`;
    const benProjectName = `Ben's Own Project ${Date.now()}`;
    const annaProject = await createProject(anna, annaProjectName, sharedKey);
    const benOwnProject = await createProject(ben, benProjectName, sharedKey);
    const token = await inviteByEmail(anna, annaProject.id, ben.email, 'MEMBER');
    await acceptInviteByToken(ben, token);

    const ctx = await contextSignedInAs(browser, ben, BASE_URL);
    try {
      const page = await ctx.newPage();
      await page.goto('/app/projects');
      await expect(page.getByRole('heading', { name: benProjectName })).toBeVisible();
      await expect(page.getByRole('heading', { name: annaProjectName })).toBeVisible();

      await page.getByRole('button', { name: `Open ${benProjectName}` }).click();
      await expect(page.locator('#board')).toBeVisible();

      const title = `Ben's own task ${Date.now()}`;
      await page.getByRole('button', { name: 'Add a task to To do' }).click();
      await page.getByLabel('New task in To do').fill(title);
      await page.getByLabel('New task in To do').press('Enter');
      await expect(page.locator('#board').getByText(title)).toBeVisible();

      // The task must land in Ben's own project, never Anna's shared one
      // of the same key - switch to Anna's project and confirm it's not
      // there.
      await page.goto('/app/projects');
      await page.getByRole('button', { name: `Open ${annaProjectName}` }).click();
      await expect(page.locator('#board')).toBeVisible();
      await expect(page.locator('#board').getByText(title)).not.toBeVisible();

      // Confirm from the server's own side too, not just the UI: the
      // task must actually be attached to Ben's own project id, not
      // Anna's.
      const tasksRes = await fetch(`${process.env.BACKEND_URL || 'http://localhost:5001'}/api/projects/${benOwnProject.id}`, {
        headers: { Authorization: `Bearer ${ben.token}` },
      });
      const { project: benProjectFull } = await tasksRes.json();
      const allTasks = benProjectFull.columns.flatMap((c: any) => c.tasks);
      expect(allTasks.some((t: any) => t.title === title)).toBe(true);
    } finally {
      await ctx.close();
    }
  });
});

test.describe('A2: signing out and someone else signing in reuses no leftover state', () => {
  test("Ben signing in right after Anna signs out, on the same page (no reload), sees only his own projects", async ({ page }) => {
    const annaProjectName = `Anna Private ${Date.now()}`;
    const benProjectName = `Ben Private ${Date.now()}`;
    await createProject(anna, annaProjectName, uniqueKey('AP'));
    await createProject(ben, benProjectName, uniqueKey('BP'));

    // Only this very first navigation is a real page.goto() - everything
    // after is a click, same as a person would actually do, so the
    // store/socket singleton never gets the free pass a page reload
    // would give it.
    await page.goto('/', { waitUntil: 'load' });
    await page.locator('[data-login]').first().click();
    await page.locator('input[name="email"]').fill(anna.email);
    await page.locator('input[name="password"]').fill(anna.password);
    await page.locator('dialog#lg').getByRole('button', { name: /^log in$/i }).click();
    await expect(page).toHaveURL(/\/app\/board/, { timeout: 15000 });

    await page.locator('button.pj').click();
    await expect(page.locator('.pop.pm span', { hasText: annaProjectName })).toBeVisible();
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Your account' }).click();
    await page.locator('.pop.mm').getByRole('button', { name: 'Settings' }).click();
    await expect(page).toHaveURL(/\/app\/settings/, { timeout: 10000 });
    await page.getByRole('tab', { name: 'Account' }).click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL('/', { timeout: 10000 });

    // Same page, no reload - signing in as someone else right after.
    await page.locator('[data-login]').first().click();
    await page.locator('input[name="email"]').fill(ben.email);
    await page.locator('input[name="password"]').fill(ben.password);
    await page.locator('dialog#lg').getByRole('button', { name: /^log in$/i }).click();
    await expect(page).toHaveURL(/\/app\/board/, { timeout: 15000 });

    await page.locator('button.pj').click();
    await expect(page.locator('.pop.pm span', { hasText: benProjectName })).toBeVisible();
    await expect(page.locator('.pop.pm span', { hasText: annaProjectName })).not.toBeVisible();
  });
});

test.describe('A3: editing a note sends its color and sharing status, not just title/content', () => {
  test('making a shared note private on edit actually makes it private on the server', async ({ browser }) => {
    const ctx = await contextSignedInAs(browser, anna, BASE_URL);
    try {
      const page = await ctx.newPage();
      await page.goto('/app/notes');
      const title = `Note ${Date.now()}`;
      await page.getByRole('button', { name: 'New note' }).click();
      const dialog = page.locator('dialog#nd');
      await dialog.getByPlaceholder('Title').fill(title);
      await dialog.getByPlaceholder('Write it down').fill('Starts shared.');
      // "Share with my team" starts checked for a new note - leave it on,
      // and pick a non-default color, to create it shared with color 1.
      await dialog.getByRole('button', { name: 'Paper color 2' }).click();
      await dialog.getByRole('button', { name: 'Save' }).click();
      const wall = page.locator('#wall');
      await expect(wall.getByText(title)).toBeVisible();

      // Re-open it and flip it private + a different color.
      await wall.getByText(title).click();
      await expect(dialog.getByPlaceholder('Title')).toHaveValue(title);
      const shareCheckbox = dialog.getByLabel('Share with my team');
      await expect(shareCheckbox).toBeChecked();
      await shareCheckbox.uncheck();
      await dialog.getByRole('button', { name: 'Paper color 4' }).click();
      await dialog.getByRole('button', { name: 'Save' }).click();

      // The dialog closes and re-renders the wall from fresh state (not
      // just a local optimistic flag) - confirm straight from the server
      // that both isPrivate and color actually changed.
      await expect(wall.getByText(title)).toBeVisible();
      const notesRes = await fetch(`${process.env.BACKEND_URL || 'http://localhost:5001'}/api/notes`, {
        headers: { Authorization: `Bearer ${anna.token}` },
      });
      const { notes } = await notesRes.json();
      const saved = notes.find((n: any) => n.title === title);
      expect(saved).toBeTruthy();
      expect(saved.isPrivate).toBe(true);
      // #c9b2e6 is "Paper color 4" (index 3 in NOTE_PALETTE), picked only
      // during the edit, not the create - proves the edit itself sent it.
      expect(saved.color).toBe('#c9b2e6');
    } finally {
      await ctx.close();
    }
  });
});

test.describe('B4: changing your password keeps you signed in', () => {
  test("the new token the server issues is actually used, not ignored", async ({ browser }) => {
    // A one-off account, not the shared pool - this test changes its
    // password, which would otherwise invalidate the pool's cached
    // token for every other spec that reuses it.
    const pat = await registerAccount('pat');
    const ctx = await contextSignedInAs(browser, pat, BASE_URL);
    try {
      const page = await ctx.newPage();
      await page.goto('/app/settings');
      await page.getByRole('tab', { name: 'Security' }).click();
      await page.getByLabel('Current password').fill(pat.password);
      const newPassword = 'NewPassword456!';
      await page.getByLabel('New password').fill(newPassword);
      await page.getByRole('button', { name: 'Change password' }).click();
      await expect(page.locator('#say')).toHaveText('Password changed', { timeout: 10000 });

      // The old token is now stale (passwordChangedAt moved) - if the
      // page kept using it instead of the one the server just issued,
      // the very next authenticated action fails/signs out. Client-side
      // nav only, no reload, so whatever token is actually in memory is
      // what gets used here.
      await page.locator('button.pj').click();
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Your account' }).click();
      await page.locator('.pop.mm').getByRole('button', { name: 'Settings' }).click();
      await expect(page).toHaveURL(/\/app\/settings/);
      await page.getByRole('tab', { name: 'Account' }).click();
      await expect(page.getByRole('heading', { name: new RegExp(`signed in as ${pat.email}`) })).toBeVisible();

      // And the token actually in use is the new one, not the old one -
      // confirm directly rather than inferring it from the UI alone.
      const liveToken = await page.evaluate(() => localStorage.getItem('auth_token'));
      expect(liveToken).not.toBe(pat.token);
      const meRes = await fetch(`${process.env.BACKEND_URL || 'http://localhost:5001'}/api/users/me`, {
        headers: { Authorization: `Bearer ${liveToken}` },
      });
      expect(meRes.ok).toBe(true);
    } finally {
      await ctx.close();
    }
  });
});
