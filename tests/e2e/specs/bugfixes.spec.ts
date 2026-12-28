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
let clara: TestAccount;

test.beforeAll(async () => {
  const pool = await sharedAccounts();
  anna = pool.anna;
  ben = pool.ben;
  clara = pool.clara;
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
      // Wait for the PATCH itself to resolve, not just the dialog closing -
      // checking the server before it has actually saved is a race, not a
      // real failure of the app. Must be a real 200, not just any matching
      // response - a 404 against a stale temporary id would otherwise pass
      // this wait too, same as the save it's meant to be checking.
      const [patchRes] = await Promise.all([
        page.waitForResponse((res) => /\/api\/notes\/[^/]+$/.test(res.url()) && res.request().method() === 'PATCH'),
        dialog.getByRole('button', { name: 'Save' }).click(),
      ]);
      expect(patchRes.status()).toBe(200);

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

test.describe('B5: an unreachable server on refresh keeps the session, not the demo', () => {
  test("a failed reload doesn't sign out or show the demo's projects", async ({ browser }) => {
    const pat2 = await registerAccount('pat2');
    const myProjectName = `Pat2 Project ${Date.now()}`;
    await createProject(pat2, myProjectName, uniqueKey('P2'));

    const ctx = await contextSignedInAs(browser, pat2, BASE_URL);
    try {
      const page = await ctx.newPage();
      await page.goto('/app/board');
      await page.locator('button.pj').click();
      await expect(page.locator('.pop.pm span', { hasText: myProjectName })).toBeVisible();
      await page.keyboard.press('Escape');

      // Everything the app needs to load its own data goes dark - not a
      // 401 (that's B6's own case), just unreachable, same as a cold or
      // sleeping server.
      await page.route('**/api/users/me', (route) => route.abort('failed'));
      await page.route('**/api/projects', (route) => route.abort('failed'));
      const tokenBefore = await page.evaluate(() => localStorage.getItem('auth_token'));

      await page.reload();
      await page.waitForTimeout(2000);

      // Still the same session - never cleared just because the server
      // couldn't be reached.
      const tokenAfter = await page.evaluate(() => localStorage.getItem('auth_token'));
      expect(tokenAfter).toBe(tokenBefore);
      // Not the login dialog, and not sent back to the desk (where the
      // demo's own projects live) as if the session had ended.
      await expect(page.locator('dialog#lg[open]')).toHaveCount(0);
      await expect(page.locator('#home')).toBeHidden();

      // Once the server's actually reachable again, "Try again" recovers
      // without ever having lost the session.
      await page.unroute('**/api/users/me');
      await page.unroute('**/api/projects');
      await page.getByRole('button', { name: 'Try again' }).click();
      await page.locator('button.pj').click();
      await expect(page.locator('.pop.pm span', { hasText: myProjectName })).toBeVisible();
    } finally {
      await ctx.close();
    }
  });
});

test.describe('B6: a session that really ends opens the login dialog with why, never the demo', () => {
  test('a genuine 401 signs out to the login dialog, not the desk', async ({ browser }) => {
    // The shared pool's clara - this only clears the browser's own copy
    // of her token (setAuthToken(null)), never anything server-side, so
    // her cached token stays good for whichever spec reuses her next.
    const clara = (await sharedAccounts()).clara;
    const ctx = await contextSignedInAs(browser, clara, BASE_URL);
    try {
      const page = await ctx.newPage();
      await page.goto('/app/board');
      await expect(page.locator('button.pj')).toBeVisible();

      await page.route('**/api/projects', (route) =>
        route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'Session expired - please log in again.' }) })
      );
      await page.reload();

      await expect(page.locator('dialog#lg[open]')).toBeVisible({ timeout: 10000 });
      await expect(page.locator('dialog#lg')).toContainText('Session expired - please log in again.');
      const tokenAfter = await page.evaluate(() => localStorage.getItem('auth_token'));
      expect(tokenAfter).toBeNull();
    } finally {
      await ctx.close();
    }
  });
});

test.describe('B7: a slow or failed board load says so, and failure offers a retry', () => {
  test('shows "waking up" while slow, and "try again" if it fails outright', async ({ browser }) => {
    const pat5 = await registerAccount('pat5');
    const projectName = `Pat5 Project ${Date.now()}`;
    await createProject(pat5, projectName, uniqueKey('P5'));

    const ctx = await contextSignedInAs(browser, pat5, BASE_URL);
    try {
      const page = await ctx.newPage();
      // Slow, not failing outright - long enough to cross apiRequest's
      // own 3s slow-request threshold, short enough to still resolve.
      await page.route('**/api/projects', async (route) => {
        await new Promise((r) => setTimeout(r, 4000));
        await route.continue();
      });
      await page.goto('/app/board');
      await expect(page.getByText('Waking up the server. This can take up to a minute.')).toBeVisible({ timeout: 10000 });
      await page.locator('button.pj').click();
      await expect(page.locator('.pop.pm span', { hasText: projectName })).toBeVisible({ timeout: 10000 });
      await page.keyboard.press('Escape');
      await page.unroute('**/api/projects');

      // Now fails outright - "Try again" is offered, and using it
      // actually retries instead of staying stuck forever.
      await page.route('**/api/projects', (route) => route.abort('failed'));
      await page.reload();
      await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible({ timeout: 10000 });
      await page.unroute('**/api/projects');
      await page.getByRole('button', { name: 'Try again' }).click();
      await page.locator('button.pj').click();
      await expect(page.locator('.pop.pm span', { hasText: projectName })).toBeVisible({ timeout: 10000 });
    } finally {
      await ctx.close();
    }
  });
});

test.describe('B8: a new account with no projects gets something to press', () => {
  test('shows the project form headed "Name your first project."', async ({ browser }) => {
    const pat6 = await registerAccount('pat6');
    const ctx = await contextSignedInAs(browser, pat6, BASE_URL);
    try {
      const page = await ctx.newPage();
      await page.goto('/app/board');
      await expect(page.getByRole('heading', { name: 'Name your first project.' })).toBeVisible();
      await page.getByRole('button', { name: 'New project' }).click();
      // Two ProjectForm instances exist in the DOM at once (boardview's
      // own and projectsview's), both always mounted - scope to the one
      // actually open.
      const dialog = page.locator('dialog.slipd[open]');
      await expect(dialog.getByRole('heading', { name: 'Name your first project.' })).toBeVisible();
      const projectName = `Pat6's First ${Date.now()}`;
      await dialog.locator('input').fill(projectName);
      await dialog.getByRole('button', { name: 'Create' }).click();
      await expect(page.locator('#board')).toBeVisible();
      await expect(page.getByRole('heading', { name: projectName })).toBeVisible();
    } finally {
      await ctx.close();
    }
  });
});

test.describe('C: live updates', () => {
  let sharedProjectId: string;
  let sharedProjectName: string;

  test.beforeAll(async () => {
    sharedProjectName = `Live Project ${Date.now()}`;
    const project = await createProject(anna, sharedProjectName, uniqueKey('LV'));
    sharedProjectId = project.id;
    const token = await inviteByEmail(anna, sharedProjectId, ben.email, 'MEMBER');
    await acceptInviteByToken(ben, token);
  });

  test('C9: your own comment does not appear twice', async ({ browser }) => {
    const ctx = await contextSignedInAs(browser, anna, BASE_URL);
    try {
      const page = await ctx.newPage();
      await page.goto('/app/projects');
      await page.getByRole('button', { name: `Open ${sharedProjectName}` }).click();
      const title = `C9 task ${Date.now()}`;
      await page.getByRole('button', { name: 'Add a task to To do' }).click();
      await page.getByLabel('New task in To do').fill(title);
      await page.getByLabel('New task in To do').press('Enter');
      await page.locator('article.card').filter({ hasText: title }).click();

      const commentText = `C9 comment ${Date.now()}`;
      await page.getByLabel('Write a comment').fill(commentText);
      await page.getByLabel('Write a comment').press('Enter');
      await page.waitForTimeout(1500);
      await expect(page.locator('.cm').getByText(commentText)).toHaveCount(1);
    } finally {
      await ctx.close();
    }
  });

  test('C10: your own checklist step does not appear twice', async ({ browser }) => {
    const ctx = await contextSignedInAs(browser, anna, BASE_URL);
    try {
      const page = await ctx.newPage();
      await page.goto('/app/projects');
      await page.getByRole('button', { name: `Open ${sharedProjectName}` }).click();
      const title = `C10 task ${Date.now()}`;
      await page.getByRole('button', { name: 'Add a task to To do' }).click();
      await page.getByLabel('New task in To do').fill(title);
      await page.getByLabel('New task in To do').press('Enter');
      await page.locator('article.card').filter({ hasText: title }).click();

      const stepText = `C10 step ${Date.now()}`;
      await page.getByLabel('Add a step').fill(stepText);
      await page.getByLabel('Add a step').press('Enter');
      await page.waitForTimeout(1500);
      await expect(page.getByText(stepText)).toHaveCount(1);
    } finally {
      await ctx.close();
    }
  });

  test('C11: deleting the newest task then adding one does not duplicate the new one, for someone else watching live', async ({ browser }) => {
    const ctxAnna = await contextSignedInAs(browser, anna, BASE_URL);
    const ctxBen = await contextSignedInAs(browser, ben, BASE_URL);
    try {
      const pageAnna = await ctxAnna.newPage();
      await pageAnna.goto('/app/projects');
      await pageAnna.getByRole('button', { name: `Open ${sharedProjectName}` }).click();

      const pageBen = await ctxBen.newPage();
      await pageBen.goto('/app/projects');
      await pageBen.getByRole('button', { name: `Open ${sharedProjectName}` }).click();

      const firstTitle = `C11 first ${Date.now()}`;
      await pageAnna.getByRole('button', { name: 'Add a task to To do' }).click();
      await pageAnna.getByLabel('New task in To do').fill(firstTitle);
      await pageAnna.getByLabel('New task in To do').press('Enter');
      await expect(pageBen.locator('article.card').filter({ hasText: firstTitle })).toHaveCount(1, { timeout: 10000 });

      // Delete the newest task (the one just created), then immediately add
      // another without waiting for the delete's own round trip to settle -
      // racing the two so the server's task-created echo for the new task
      // can land before the client has heard back about the delete, on both
      // Anna's own screen and Ben's, who is just watching.
      await pageAnna.locator('article.card').filter({ hasText: firstTitle }).click();
      await pageAnna.getByRole('button', { name: 'Delete task' }).click();
      await pageAnna.getByRole('button', { name: 'Delete', exact: true }).click();
      await expect(pageAnna.locator('article.card').filter({ hasText: firstTitle })).toHaveCount(0);

      // A refresh here is the whole point: it forces the client to
      // recompute its own "next task number" from scratch, from whatever
      // tasks are left (deleteTask() never lowers that), after the
      // project's actual newest task is gone.
      await pageAnna.reload();
      await pageAnna.waitForSelector('article.card, .empty-state, h1');

      const secondTitle = `C11 second ${Date.now()}`;
      await pageAnna.getByRole('button', { name: 'Add a task to To do' }).click();
      await pageAnna.getByLabel('New task in To do').fill(secondTitle);
      await pageAnna.getByLabel('New task in To do').press('Enter');
      await pageAnna.waitForTimeout(2500);

      await expect(pageAnna.locator('article.card').filter({ hasText: firstTitle })).toHaveCount(0);
      await expect(pageAnna.locator('article.card').filter({ hasText: secondTitle })).toHaveCount(1);
      await expect(pageBen.locator('article.card').filter({ hasText: firstTitle })).toHaveCount(0);
      await expect(pageBen.locator('article.card').filter({ hasText: secondTitle })).toHaveCount(1);
    } finally {
      await ctxAnna.close();
      await ctxBen.close();
    }
  });

  test('C13: a renamed project and a newly-joined member appear live, no refresh', async ({ browser }) => {
    const clara = (await sharedAccounts()).clara;
    const ctxBen = await contextSignedInAs(browser, ben, BASE_URL);
    try {
      const pageBen = await ctxBen.newPage();
      await pageBen.goto('/app/projects');
      await expect(pageBen.getByRole('heading', { name: sharedProjectName })).toBeVisible();
      // The socket only joins each of Ben's project rooms after this page's
      // own load finishes (serverstore.ts's rejoin()) - give that a moment
      // so the update below doesn't race a join that just hasn't landed yet.
      await pageBen.waitForTimeout(1000);

      const newName = `Renamed Live Project ${Date.now()}`;
      const updateRes = await fetch(`${process.env.BACKEND_URL || 'http://localhost:5001'}/api/projects/${sharedProjectId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${anna.token}` },
        body: JSON.stringify({ name: newName }),
      });
      expect(updateRes.ok).toBe(true);
      await expect(pageBen.getByRole('heading', { name: newName })).toBeVisible({ timeout: 20000 });

      const token = await inviteByEmail(anna, sharedProjectId, clara.email, 'MEMBER');
      await acceptInviteByToken(clara, token);
      await pageBen.goto('/app/team');
      await expect(pageBen.getByText('clara', { exact: false })).toBeVisible({ timeout: 20000 });
    } finally {
      await ctxBen.close();
    }
  });

  test('C12: dragging a card lands it where it was dropped, live for a watcher, and stays put after a refresh', async ({ browser }) => {
    const ctxAnna = await contextSignedInAs(browser, anna, BASE_URL);
    const ctxBen = await contextSignedInAs(browser, ben, BASE_URL);
    try {
      const projectName = `Drag Project ${Date.now()}`;
      const project = await createProject(anna, projectName, uniqueKey('DR'));
      const token = await inviteByEmail(anna, project.id, ben.email, 'MEMBER');
      await acceptInviteByToken(ben, token);

      const pageAnna = await ctxAnna.newPage();
      await pageAnna.goto('/app/projects');
      await pageAnna.getByRole('button', { name: `Open ${projectName}` }).click();

      const pageBen = await ctxBen.newPage();
      await pageBen.goto('/app/projects');
      await pageBen.getByRole('button', { name: `Open ${projectName}` }).click();
      await pageBen.waitForTimeout(1000);

      const titleA = `Drag A ${Date.now()}`;
      const titleB = `Drag B ${Date.now()}`;
      const titleC = `Drag C ${Date.now()}`;
      for (const title of [titleA, titleB, titleC]) {
        await pageAnna.getByRole('button', { name: 'Add a task to To do' }).click();
        await pageAnna.getByLabel('New task in To do').fill(title);
        await pageAnna.getByLabel('New task in To do').press('Enter');
        await expect(pageAnna.locator('article.card').filter({ hasText: title })).toHaveCount(1);
      }
      // New tasks land at the top (both locally and, now, on the server -
      // see tasks.routes.ts), so the column reads top to bottom: C, B, A.
      const listAnna = pageAnna.locator('.sheet[data-c="0"] .list');
      const listBen = pageBen.locator('.sheet[data-c="0"] .list');
      await expect(listAnna.locator('article.card')).toHaveCount(3);
      await expect(listAnna.locator('article.card b')).toHaveText([titleC, titleB, titleA]);

      // Drag A (currently last) to land right after C - between C and B.
      const cardA = pageAnna.locator('article.card').filter({ hasText: titleA });
      const cardC = pageAnna.locator('article.card').filter({ hasText: titleC });
      const aBox = (await cardA.boundingBox())!;
      const cBox = (await cardC.boundingBox())!;
      await pageAnna.mouse.move(aBox.x + aBox.width / 2, aBox.y + aBox.height / 2);
      await pageAnna.mouse.down();
      await pageAnna.mouse.move(aBox.x + aBox.width / 2, aBox.y + aBox.height / 2 - 20, { steps: 5 });
      await pageAnna.mouse.move(cBox.x + cBox.width / 2, cBox.y + cBox.height + 2, { steps: 10 });
      await pageAnna.mouse.up();

      await expect(listAnna.locator('article.card b')).toHaveText([titleC, titleA, titleB], { timeout: 10000 });
      // Live, on Ben's screen too, no refresh.
      await expect(listBen.locator('article.card b')).toHaveText([titleC, titleA, titleB], { timeout: 10000 });

      // Now drag C (currently first) to the very end of the column.
      const cardCagain = pageAnna.locator('article.card').filter({ hasText: titleC });
      const ccBox = (await cardCagain.boundingBox())!;
      const lastBox = (await listAnna.locator('article.card').last().boundingBox())!;
      await pageAnna.mouse.move(ccBox.x + ccBox.width / 2, ccBox.y + ccBox.height / 2);
      await pageAnna.mouse.down();
      await pageAnna.mouse.move(ccBox.x + ccBox.width / 2, ccBox.y + ccBox.height / 2 + 20, { steps: 5 });
      await pageAnna.mouse.move(lastBox.x + lastBox.width / 2, lastBox.y + lastBox.height + 40, { steps: 10 });
      await pageAnna.mouse.up();

      await expect(listAnna.locator('article.card b')).toHaveText([titleA, titleB, titleC], { timeout: 10000 });
      await expect(listBen.locator('article.card b')).toHaveText([titleA, titleB, titleC], { timeout: 10000 });

      await pageAnna.reload();
      await expect(pageAnna.locator('.sheet[data-c="0"] .list article.card b')).toHaveText([titleA, titleB, titleC], {
        timeout: 10000,
      });
    } finally {
      await ctxAnna.close();
      await ctxBen.close();
    }
  });

  test('C14: someone removed from a project, or whose project was deleted, is told at once and taken off it', async ({
    browser,
  }) => {
    const ctxBen = await contextSignedInAs(browser, ben, BASE_URL);
    try {
      const pageBen = await ctxBen.newPage();

      const removedName = `Removed From ${Date.now()}`;
      const removedProject = await createProject(anna, removedName, uniqueKey('RM'));
      const tokenA = await inviteByEmail(anna, removedProject.id, ben.email, 'MEMBER');
      await acceptInviteByToken(ben, tokenA);

      const deletedName = `Deleted Project ${Date.now()}`;
      const deletedProject = await createProject(anna, deletedName, uniqueKey('DL'));
      const tokenB = await inviteByEmail(anna, deletedProject.id, ben.email, 'MEMBER');
      await acceptInviteByToken(ben, tokenB);

      await pageBen.goto('/app/projects');
      await pageBen.getByRole('button', { name: `Open ${removedName}` }).click();
      await pageBen.waitForTimeout(1000);

      const removeRes = await fetch(
        `${process.env.BACKEND_URL || 'http://localhost:5001'}/api/team/projects/${removedProject.id}/members/${ben.userId}`,
        { method: 'DELETE', headers: { Authorization: `Bearer ${anna.token}` } }
      );
      expect(removeRes.ok).toBe(true);

      await expect(pageBen.locator('#say')).toHaveText('You were removed from that project', { timeout: 10000 });
      // Taken off it at once - its name no longer shows as the current
      // board, and it's gone from the switcher entirely.
      await expect(pageBen.getByRole('heading', { name: removedName })).toHaveCount(0);
      await pageBen.locator('button.pj').click();
      await expect(pageBen.locator('.pop.pm span', { hasText: removedName })).toHaveCount(0);
      await pageBen.getByRole('button', { name: 'All projects' }).click();

      await pageBen.getByRole('button', { name: `Open ${deletedName}` }).click();
      await pageBen.waitForTimeout(1000);

      const deleteRes = await fetch(`${process.env.BACKEND_URL || 'http://localhost:5001'}/api/projects/${deletedProject.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${anna.token}` },
      });
      expect(deleteRes.ok).toBe(true);

      await expect(pageBen.locator('#say')).toHaveText('That project was deleted', { timeout: 10000 });
      await expect(pageBen.getByRole('heading', { name: deletedName })).toHaveCount(0);
      await pageBen.locator('button.pj').click();
      await expect(pageBen.locator('.pop.pm span', { hasText: deletedName })).toHaveCount(0);
    } finally {
      await ctxBen.close();
    }
  });

  test('C15: a refused change undoes only itself, not whatever anyone else changed meanwhile', async ({ browser }) => {
    const ctxAnna = await contextSignedInAs(browser, anna, BASE_URL);
    const ctxBen = await contextSignedInAs(browser, ben, BASE_URL);
    try {
      const originalName = `Rollback Project ${Date.now()}`;
      const project = await createProject(anna, originalName, uniqueKey('RB'));
      const token = await inviteByEmail(anna, project.id, ben.email, 'MEMBER');
      await acceptInviteByToken(ben, token);

      const pageAnna = await ctxAnna.newPage();
      await pageAnna.goto('/app/projects');
      await pageAnna.getByRole('button', { name: `Open ${originalName}` }).click();

      const taskTitle = `Rollback task ${Date.now()}`;
      await pageAnna.getByRole('button', { name: 'Add a task to To do' }).click();
      await pageAnna.getByLabel('New task in To do').fill(taskTitle);
      await pageAnna.getByLabel('New task in To do').press('Enter');

      await pageAnna.route(`**/api/projects/${project.id}`, (route) => {
        if (route.request().method() === 'PUT') route.fulfill({ status: 500, body: JSON.stringify({ error: 'Nope' }) });
        else route.continue();
      });

      // Navigate to the projects list client-side (no reload) to open the
      // rename form, matching how every other multi-step test in this file
      // avoids page.goto() after its first navigation.
      await pageAnna.locator('button.pj').click();
      await pageAnna.getByRole('button', { name: 'All projects' }).click();
      await pageAnna.locator('article.book').filter({ hasText: originalName }).getByRole('button', { name: 'Rename' }).click();
      const newName = `Renamed But Refused ${Date.now()}`;
      await pageAnna.locator('dialog.slipd[open] input').first().fill(newName);
      await pageAnna.locator('dialog.slipd[open]').getByRole('button', { name: 'Save' }).click();

      // While that PUT is failing, Ben adds a comment to the same task -
      // a change the server already accepted, in flight at the same time.
      const commentText = `Ben's comment survives ${Date.now()}`;
      const tasksRes = await fetch(`${process.env.BACKEND_URL || 'http://localhost:5001'}/api/projects/${project.id}`, {
        headers: { Authorization: `Bearer ${anna.token}` },
      });
      const { project: fullProject } = await tasksRes.json();
      const createdTask = fullProject.columns.flatMap((c: any) => c.tasks).find((t: any) => t.title === taskTitle);
      await fetch(`${process.env.BACKEND_URL || 'http://localhost:5001'}/api/tasks/${createdTask.id}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ben.token}` },
        body: JSON.stringify({ content: commentText }),
      });

      // The rename undoes - back to the original name - but Ben's comment,
      // a completely separate piece of state, is not touched by that undo.
      await expect(pageAnna.getByRole('heading', { name: originalName })).toBeVisible({ timeout: 10000 });
      await pageAnna.locator('button.pj').click();
      await pageAnna.getByRole('button', { name: 'Board' }).click();
      await pageAnna.locator('article.card').filter({ hasText: taskTitle }).click();
      await expect(pageAnna.locator('.cm').getByText(commentText)).toBeVisible({ timeout: 10000 });
    } finally {
      await ctxAnna.close();
      await ctxBen.close();
    }
  });

  test('C16: a refused comment, note edit/pin, note delete, cancelled invite, profile save or project delete undoes, with a toast saying why', async ({ browser }) => {
    // A dedicated one-off account, not the shared pool - this test changes
    // its own profile and deletes its own project, which would otherwise
    // corrupt every other spec that reuses anna/ben.
    const pat = await registerAccount('rb16');
    const ctx = await contextSignedInAs(browser, pat, BASE_URL);
    try {
      const projectName = `Rollback16 ${Date.now()}`;
      const project = await createProject(pat, projectName, uniqueKey('R6'));
      // deleteOrLeaveProject refuses to delete someone's last project - a
      // second one is just there so the delete-and-undo check below can
      // actually reach the server call.
      await createProject(pat, `Rollback16 spare ${Date.now()}`, uniqueKey('R6'));
      const page = await ctx.newPage();
      await page.goto('/app/projects');
      await page.getByRole('button', { name: `Open ${projectName}` }).click();

      // -- comment --
      const taskTitle = `C16 task ${Date.now()}`;
      await page.getByRole('button', { name: 'Add a task to To do' }).click();
      await page.getByLabel('New task in To do').fill(taskTitle);
      await page.getByLabel('New task in To do').press('Enter');
      await page.locator('article.card').filter({ hasText: taskTitle }).click();

      await page.route('**/api/tasks/*/comments', (route) => route.fulfill({ status: 500, body: JSON.stringify({ error: 'Nope' }) }));
      const commentText = `refused comment ${Date.now()}`;
      await page.getByLabel('Write a comment').fill(commentText);
      await page.getByLabel('Write a comment').press('Enter');
      await expect(page.locator('#say')).toContainText('Nope', { timeout: 10000 });
      await expect(page.locator('.cm').getByText(commentText)).toHaveCount(0);
      await page.unroute('**/api/tasks/*/comments');
      await page.keyboard.press('Escape');

      // -- note edit + pin --
      await page.goto('/app/notes');
      const noteTitle = `C16 note ${Date.now()}`;
      await page.getByRole('button', { name: 'New note' }).click();
      const noteDialog = page.locator('dialog#nd');
      await noteDialog.getByPlaceholder('Title').fill(noteTitle);
      await noteDialog.getByRole('button', { name: 'Save' }).click();
      const wall = page.locator('#wall');
      await expect(wall.getByText(noteTitle)).toBeVisible();

      await page.route('**/api/notes/*', (route) => {
        if (route.request().method() === 'PATCH') route.fulfill({ status: 500, body: JSON.stringify({ error: 'Nope' }) });
        else route.continue();
      });
      await wall.getByText(noteTitle).click();
      const renamedNoteTitle = `${noteTitle} renamed`;
      await noteDialog.getByPlaceholder('Title').fill(renamedNoteTitle);
      await noteDialog.getByLabel('Keep at the top').check();
      await noteDialog.getByRole('button', { name: 'Save' }).click();
      await expect(page.locator('#say')).toContainText('Nope', { timeout: 10000 });
      await expect(wall.getByText(noteTitle, { exact: true })).toBeVisible();
      await expect(wall.getByText(renamedNoteTitle)).toHaveCount(0);
      await wall.getByText(noteTitle, { exact: true }).click();
      await expect(noteDialog.getByPlaceholder('Title')).toHaveValue(noteTitle);
      await expect(noteDialog.getByLabel('Keep at the top')).not.toBeChecked();
      // No Escape here: this note dialog has no close button of its own
      // (Save, "Make it a task" and Delete are the only ways out) - a real
      // user's only way to dismiss it without one of those is Escape,
      // relying on the native <dialog> cancel event, which WebKit doesn't
      // fire reliably under automation. The dialog is already open on the
      // right note, so the delete check below just reuses it.

      // -- note delete --
      await page.unroute('**/api/notes/*');
      await page.route('**/api/notes/*', (route) => {
        if (route.request().method() === 'DELETE') route.fulfill({ status: 500, body: JSON.stringify({ error: 'Nope' }) });
        else route.continue();
      });
      await noteDialog.getByRole('button', { name: 'Delete' }).click();
      await page.locator('dialog.slipd[open]').getByRole('button', { name: 'Delete', exact: true }).click();
      await expect(page.locator('#say')).toContainText('Nope', { timeout: 10000 });
      await expect(wall.getByText(noteTitle, { exact: true })).toBeVisible();
      await page.unroute('**/api/notes/*');

      // -- cancel invite --
      await page.goto('/app/team');
      const inviteEmail = `invitee-${Date.now()}@example.com`;
      await page.getByPlaceholder('name@company.com').fill(inviteEmail);
      await page.getByRole('button', { name: 'Send invite' }).click();
      await expect(page.getByText(inviteEmail)).toBeVisible({ timeout: 10000 });
      // cancelInvite() needs the invitation's server id, which invite()
      // only has once its own getProjectInvitations() round trip (fired
      // after the invite itself lands) finishes - give it a moment.
      await page.waitForTimeout(1500);

      await page.route('**/api/team/projects/*/invitations/*', (route) => route.fulfill({ status: 500, body: JSON.stringify({ error: 'Nope' }) }));
      await page.getByRole('button', { name: 'Cancel' }).click();
      await expect(page.locator('#say')).toContainText('Nope', { timeout: 10000 });
      await expect(page.getByText(inviteEmail)).toBeVisible();
      await page.unroute('**/api/team/projects/*/invitations/*');

      // -- profile save --
      // ProfileTab's own text inputs are seeded once at mount and never
      // resync to state.me afterward, so they're not a reliable place to
      // read back a rollback from - the "Your account" avatar bubble in
      // the app chrome is, since it re-renders live off state.me.initials.
      await page.goto('/app/settings');
      const avatar = page.locator('#meb');
      await expect(avatar).toHaveText('RT', { timeout: 10000 });
      await page.route('**/api/users/profile', (route) => {
        if (route.request().method() === 'PUT') route.fulfill({ status: 500, body: JSON.stringify({ error: 'Nope' }) });
        else route.continue();
      });
      const settings = page.locator('#p-settings');
      await settings.getByLabel('First name').fill('Zzz');
      await settings.getByRole('button', { name: 'Save changes' }).click();
      await expect(page.locator('#say')).toContainText('Nope', { timeout: 10000 });
      await expect(avatar).toHaveText('RT');
      await page.unroute('**/api/users/profile');

      // -- delete project (last, since it removes it from the UI) --
      await page.goto('/app/projects');
      await page.route(`**/api/projects/${project.id}`, (route) => {
        if (route.request().method() === 'DELETE') route.fulfill({ status: 500, body: JSON.stringify({ error: 'Nope' }) });
        else route.continue();
      });
      await page.locator('article.book').filter({ hasText: projectName }).getByRole('button', { name: 'Delete' }).click();
      await page.locator('dialog.slipd[open]').getByRole('button', { name: 'Delete', exact: true }).click();
      await expect(page.locator('#say')).toContainText('Nope', { timeout: 10000 });
      await expect(page.getByRole('heading', { name: projectName })).toBeVisible();
    } finally {
      await ctx.close();
    }
  });

  test('a note dialog\'s Cancel button closes it without saving', async ({ browser }) => {
    // The note dialog has no close button of its own but Save, "Make it
    // a task" and Delete - Escape is a real browser's own way out, but
    // not one a phone offers, and not one WebKit honors reliably under
    // automation (see the fix this test guards). Cancel is the one way
    // out that doesn't depend on either.
    const ctx = await contextSignedInAs(browser, anna, BASE_URL);
    try {
      const page = await ctx.newPage();
      await page.goto('/app/notes');
      const title = `Cancel check ${Date.now()}`;
      await page.getByRole('button', { name: 'New note' }).click();
      const dialog = page.locator('dialog#nd');
      await dialog.getByPlaceholder('Title').fill(title);
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog).toBeHidden();
      await expect(page.locator('#wall').getByText(title)).toHaveCount(0);
    } finally {
      await ctx.close();
    }
  });

  test('C17: a wifi blip the socket itself survives still ends with "Connected", not stuck on "Reconnecting…"', async ({ browser }) => {
    const ctx = await contextSignedInAs(browser, anna, BASE_URL);
    try {
      const page = await ctx.newPage();
      await page.goto('/app/board');
      // connectSocket() (where the offline/online listeners this test
      // exercises get attached) only runs once loadAll() resolves - but
      // the board renders immediately from the same seed data every page
      // starts from, "DU" initials included, well before that real load
      // finishes. Wait for the avatar to show anna's own real initials
      // ("AT", from registerAccount('anna')'s firstName/lastName) rather
      // than something that's already on screen from the seed.
      await expect(page.locator('#meb')).toHaveText('AT', { timeout: 20000 });

      // A synthetic 'offline'/'online' pair - unlike context.setOffline(),
      // this never touches the real network, so the real socket connection
      // (and the real server round trip "Connected" needs) stays up the
      // whole time: exactly "a blip the socket itself survives".
      await page.evaluate(() => window.dispatchEvent(new Event('offline')));
      await expect(page.locator('#say')).toHaveText('Reconnecting…');

      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      // The toast's own 2.6s auto-hide would otherwise make a bug here
      // look like a pass - wait past it, then confirm "Connected" was the
      // next thing actually said, not just that "Reconnecting…" faded.
      await expect(page.locator('#say')).toHaveText('Connected', { timeout: 10000 });
    } finally {
      await ctx.close();
    }
  });

  test('C18: opening the board does not fire a comments+checklist request per task', async ({ browser }) => {
    const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:5001';
    const ctx = await contextSignedInAs(browser, anna, BASE_URL);
    try {
      const projectName = `N+1 Project ${Date.now()}`;
      const project = await createProject(anna, projectName, uniqueKey('N1'));
      const columnId = project.columns[0].id;
      const taskTitles = [`N1 task A ${Date.now()}`, `N1 task B ${Date.now()}`, `N1 task C ${Date.now()}`];
      const commentText = `comment on task ${Date.now()}`;
      const checklistText = `step on task ${Date.now()}`;
      for (const title of taskTitles) {
        const res = await fetch(`${BACKEND_URL}/api/tasks`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${anna.token}` },
          body: JSON.stringify({ projectId: project.id, columnId, title }),
        });
        const { task } = await res.json();
        await fetch(`${BACKEND_URL}/api/tasks/${task.id}/comments`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${anna.token}` },
          body: JSON.stringify({ content: commentText }),
        });
        await fetch(`${BACKEND_URL}/api/tasks/${task.id}/checklist`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${anna.token}` },
          body: JSON.stringify({ text: checklistText }),
        });
      }

      const page = await ctx.newPage();
      const perTaskRequests: string[] = [];
      page.on('request', (req) => {
        if (/\/api\/tasks\/[^/]+\/(comments|checklist)$/.test(req.url()) && req.method() === 'GET') {
          perTaskRequests.push(req.url());
        }
      });

      await page.goto('/app/projects');
      await page.getByRole('button', { name: `Open ${projectName}` }).click();
      await expect(page.locator('article.card').filter({ hasText: taskTitles[0] })).toBeVisible({ timeout: 15000 });
      await expect(page.locator('article.card').filter({ hasText: taskTitles[2] })).toBeVisible();

      // The comment/checklist data still has to actually be there - this
      // isn't "stopped loading it", it's "loads it a different way".
      await page.locator('article.card').filter({ hasText: taskTitles[1] }).click();
      await expect(page.locator('.cm').getByText(commentText)).toBeVisible();
      await expect(page.getByText(checklistText)).toBeVisible();
      await page.keyboard.press('Escape');

      expect(perTaskRequests, `expected no per-task comments/checklist requests, got: ${perTaskRequests.join(', ')}`).toHaveLength(0);
    } finally {
      await ctx.close();
    }
  });
});

test.describe('D: people', () => {
  test('D19: a non-owner Admin can manage the team, and a Viewer is told they are one, not "a member"', async ({ browser }) => {
    const projectName = `D19 Project ${Date.now()}`;
    const project = await createProject(anna, projectName, uniqueKey('D19'));
    const adminToken = await inviteByEmail(anna, project.id, ben.email, 'ADMIN');
    await acceptInviteByToken(ben, adminToken);
    const viewerToken = await inviteByEmail(anna, project.id, clara.email, 'VIEWER');
    await acceptInviteByToken(clara, viewerToken);

    const ctxBen = await contextSignedInAs(browser, ben, BASE_URL);
    const ctxClara = await contextSignedInAs(browser, clara, BASE_URL);
    try {
      // A hard page.goto() to /app/team after clicking "Open" would reload
      // the whole app and lose the in-memory activeProjectIndex the click
      // just set, landing back on whatever project loads by default -
      // the nav button does the same move client-side, within the SPA.
      const pageBen = await ctxBen.newPage();
      await pageBen.goto('/app/projects');
      await pageBen.getByRole('button', { name: `Open ${projectName}` }).click();
      await expect(pageBen.locator('#pn')).toHaveText(projectName, { timeout: 10000 });
      await pageBen.locator('button[data-go="team"]').click();

      // A non-owner holding the Admin role gets the real management UI,
      // not the member-only "you can't do anything here" fallback.
      await expect(pageBen.getByRole('heading', { name: 'Invite someone' })).toBeVisible({ timeout: 10000 });
      await expect(pageBen.getByLabel(/^Role for /).first()).toBeVisible();
      await expect(pageBen.getByRole('button', { name: 'Remove' }).first()).toBeVisible();

      const pageClara = await ctxClara.newPage();
      await pageClara.goto('/app/projects');
      await pageClara.getByRole('button', { name: `Open ${projectName}` }).click();
      await expect(pageClara.locator('#pn')).toHaveText(projectName, { timeout: 10000 });
      await pageClara.locator('button[data-go="team"]').click();

      // A Viewer is told the truth about their own role, not called "a
      // member" (and still can't invite or manage anyone).
      await expect(pageClara.getByRole('heading', { name: 'You\u2019re a viewer here' })).toBeVisible({ timeout: 10000 });
      await expect(pageClara.getByRole('heading', { name: 'Invite someone' })).toHaveCount(0);
    } finally {
      await ctxBen.close();
      await ctxClara.close();
    }
  });

  test('D20: "Suggest someone" never picks a Viewer, and asks the server to decide', async ({ browser }) => {
    const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:5001';
    const projectName = `D20 Project ${Date.now()}`;
    const project = await createProject(anna, projectName, uniqueKey('D20'));
    const columnId = project.columns[0].id;
    const memberToken = await inviteByEmail(anna, project.id, ben.email, 'MEMBER');
    await acceptInviteByToken(ben, memberToken);
    const viewerToken = await inviteByEmail(anna, project.id, clara.email, 'VIEWER');
    await acceptInviteByToken(clara, viewerToken);

    // Anna already has an open task (herself); Ben has none; Clara (a
    // Viewer) also has none but can never be the one "fewest open tasks"
    // actually picks - the old client-only heuristic didn't know that and
    // would always prefer her tied-for-lowest count of zero.
    const loadedRes = await fetch(`${BACKEND_URL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${anna.token}` },
      body: JSON.stringify({ projectId: project.id, columnId, title: `D20 loaded task ${Date.now()}`, assigneeId: anna.userId }),
    });
    expect(loadedRes.ok).toBe(true);

    const targetTitle = `D20 target task ${Date.now()}`;
    const targetRes = await fetch(`${BACKEND_URL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${anna.token}` },
      body: JSON.stringify({ projectId: project.id, columnId, title: targetTitle }),
    });
    const { task: targetTask } = await targetRes.json();

    const ctx = await contextSignedInAs(browser, anna, BASE_URL);
    try {
      const page = await ctx.newPage();
      let autoAssignCalled = false;
      page.on('request', (req) => {
        if (req.method() === 'POST' && /\/api\/tasks\/[^/]+\/auto-assign$/.test(req.url())) autoAssignCalled = true;
      });

      await page.goto('/app/projects');
      await page.getByRole('button', { name: `Open ${projectName}` }).click();
      await expect(page.locator('#pn')).toHaveText(projectName, { timeout: 15000 });

      await page.locator('article.card').filter({ hasText: targetTitle }).click();
      await page.locator('#tw').selectOption({ label: 'Suggest someone' });
      await expect(page.locator('#say')).not.toHaveText('', { timeout: 10000 });

      expect(autoAssignCalled, 'expected a POST to /auto-assign, suggestion stayed purely client-side').toBe(true);

      const tasksRes = await fetch(`${BACKEND_URL}/api/tasks`, { headers: { Authorization: `Bearer ${anna.token}` } });
      const { tasks } = await tasksRes.json();
      const saved = tasks.find((t: any) => t.id === targetTask.id);
      expect(saved).toBeTruthy();
      expect(saved.assigneeId).toBe(ben.userId);
    } finally {
      await ctx.close();
    }
  });

  test('D21: a task keeps its logged focus time across a refresh', async ({ browser }) => {
    test.setTimeout(60000);
    const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:5001';
    const projectName = `D21 Project ${Date.now()}`;
    const project = await createProject(anna, projectName, uniqueKey('D21'));
    const columnId = project.columns[0].id;
    const taskTitle = `D21 task ${Date.now()}`;
    const taskRes = await fetch(`${BACKEND_URL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${anna.token}` },
      body: JSON.stringify({ projectId: project.id, columnId, title: taskTitle }),
    });
    const { task } = await taskRes.json();

    const startRes = await fetch(`${BACKEND_URL}/api/sessions/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${anna.token}` },
      body: JSON.stringify({ duration: 7200, projectId: project.id, taskId: task.id }),
    });
    const { session } = await startRes.json();

    // The backend throws away anything under 30 real seconds (too short
    // to mean anything) - there's no way to log focus time faster than
    // actually spending it.
    await new Promise((resolve) => setTimeout(resolve, 31000));

    const completeRes = await fetch(`${BACKEND_URL}/api/sessions/${session.id}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${anna.token}` },
      body: JSON.stringify({}),
    });
    const { session: completed } = await completeRes.json();
    expect(completed.actualDuration).toBeGreaterThanOrEqual(30);

    const ctx = await contextSignedInAs(browser, anna, BASE_URL);
    try {
      const page = await ctx.newPage();
      await page.goto('/app/projects');
      await page.getByRole('button', { name: `Open ${projectName}` }).click();
      await expect(page.locator('#pn')).toHaveText(projectName, { timeout: 15000 });

      await page.locator('article.card').filter({ hasText: taskTitle }).click();
      await expect(page.locator('.ftm b')).not.toHaveText('0 min', { timeout: 10000 });
      const loggedBeforeRefresh = await page.locator('.ftm b').textContent();

      await page.reload();
      await expect(page.locator('#pn')).toHaveText(projectName, { timeout: 15000 });
      await page.locator('article.card').filter({ hasText: taskTitle }).click();
      await expect(page.locator('.ftm b')).toHaveText(loggedBeforeRefresh || '', { timeout: 10000 });
    } finally {
      await ctx.close();
    }
  });
});

test.describe('E1: a wrong password in Settings never signs you out', () => {
  test('wrong password on password change, email change, and account deletion all stay signed in', async ({ browser }) => {
    const pat7 = await registerAccount('pat7');
    const ctx = await contextSignedInAs(browser, pat7, BASE_URL);
    try {
      const page = await ctx.newPage();
      await page.goto('/app/settings');

      // -- password change --
      await page.getByRole('tab', { name: 'Security' }).click();
      await page.getByLabel('Current password').fill('definitely-wrong');
      await page.getByLabel('New password').fill('SomeNewPassword789!');
      await page.getByRole('button', { name: 'Change password' }).click();
      await expect(page.getByText('Current password is incorrect.')).toBeVisible({ timeout: 10000 });
      await expect(page.locator('dialog#lg[open]')).toHaveCount(0);
      let token = await page.evaluate(() => localStorage.getItem('auth_token'));
      expect(token).toBe(pat7.token);

      // -- email change, no/wrong password --
      await page.getByRole('tab', { name: 'Profile' }).click();
      const settings = page.locator('#p-settings');
      await expect(settings.getByLabel('Email')).toHaveValue(pat7.email, { timeout: 10000 });
      const newEmail = `pat7-changed-${Date.now()}@valex-test.local`;
      await settings.getByLabel('Email').fill(newEmail);
      await expect(settings.getByLabel('Current password')).toBeVisible();
      await settings.getByLabel('Current password').fill('still-wrong');
      await settings.getByRole('button', { name: 'Save changes' }).click();
      await expect(page.locator('#say')).toContainText('Current password is incorrect.', { timeout: 10000 });
      await expect(page.locator('dialog#lg[open]')).toHaveCount(0);
      token = await page.evaluate(() => localStorage.getItem('auth_token'));
      expect(token).toBe(pat7.token);

      // -- account deletion, wrong password --
      await page.getByRole('tab', { name: 'Account' }).click();
      await page.locator('#p-settings').getByLabel('Password').fill('nope-not-it');
      await page.getByRole('button', { name: 'Delete my account' }).click();
      await page.locator('dialog.slipd[open]').getByRole('button', { name: 'Delete', exact: true }).click();
      await expect(page.getByText('Password is incorrect.')).toBeVisible({ timeout: 10000 });
      await expect(page.locator('dialog#lg[open]')).toHaveCount(0);
      token = await page.evaluate(() => localStorage.getItem('auth_token'));
      expect(token).toBe(pat7.token);

      // The session really is still good, not just "no login dialog yet".
      const meRes = await fetch(`${process.env.BACKEND_URL || 'http://localhost:5001'}/api/users/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(meRes.ok).toBe(true);
    } finally {
      await ctx.close();
    }
  });
});

test.describe('E2/E3: Settings shows the signed-in person, and asks for a password only when the email changes', () => {
  test("Profile fills in with the real account's own data, not the demo placeholder", async ({ browser }) => {
    const pat8 = await registerAccount('pat8');
    const ctx = await contextSignedInAs(browser, pat8, BASE_URL);
    try {
      const page = await ctx.newPage();
      await page.goto('/app/settings');
      const settings = page.locator('#p-settings');
      await expect(settings.getByLabel('First name')).toHaveValue('pat8', { timeout: 10000 });
      await expect(settings.getByLabel('Email')).toHaveValue(pat8.email);
      await expect(settings.getByLabel('First name')).not.toHaveValue('Demo');
      await expect(settings.getByLabel('Email')).not.toHaveValue('demo@valex.app');
      await expect(page.locator('#meb')).not.toHaveText('DU');

      // No "Current password" box until the email is actually changed...
      await expect(settings.getByLabel('Current password')).toHaveCount(0);

      // ...and it goes away again if the email is edited back to its own value.
      await settings.getByLabel('Email').fill(`${pat8.email}x`);
      await expect(settings.getByLabel('Current password')).toBeVisible();
      await settings.getByLabel('Email').fill(pat8.email);
      await expect(settings.getByLabel('Current password')).toHaveCount(0);

      // A real, correct save only sends what changed, and actually works.
      await settings.getByLabel('Username').fill(`pat8renamed${Date.now().toString(36)}`);
      await settings.getByRole('button', { name: 'Save changes' }).click();
      await expect(page.locator('#say')).toHaveText('Saved', { timeout: 10000 });
    } finally {
      await ctx.close();
    }
  });
});

test.describe('E4: pages other than the board never show the board\u2019s own empty/failed message', () => {
  test('Settings renders immediately for a brand-new account, with no "Name your first project." bleeding through', async ({ browser }) => {
    const pat9 = await registerAccount('pat9');
    const ctx = await contextSignedInAs(browser, pat9, BASE_URL);
    try {
      const page = await ctx.newPage();
      await page.goto('/app/settings');
      await expect(page.getByRole('heading', { name: 'Your profile' })).toBeVisible({ timeout: 10000 });
      await expect(page.getByRole('heading', { name: 'Name your first project.' })).toBeHidden();
    } finally {
      await ctx.close();
    }
  });
});

test.describe('E5: pages that need project data show their own empty/failed state, never a blank page', () => {
  test('Focus, AI, Analytics and Team all offer "Name your first project." for a brand-new account', async ({ browser }) => {
    const pat10 = await registerAccount('pat10');
    const ctx = await contextSignedInAs(browser, pat10, BASE_URL);
    try {
      const page = await ctx.newPage();
      for (const path of ['/app/focus', '/app/ai', '/app/analytics', '/app/team']) {
        await page.goto(path);
        await expect(page.getByRole('heading', { name: 'Name your first project.' })).toBeVisible({ timeout: 10000 });
        await expect(page.getByRole('button', { name: 'Go to the board' })).toBeVisible();
      }
    } finally {
      await ctx.close();
    }
  });

  test('a failed load shows "Couldn\u2019t load..." with Try again, on Focus and Notes alike - never "No notes yet."', async ({ browser }) => {
    const pat11 = await registerAccount('pat11');
    await createProject(pat11, `E5 Project ${Date.now()}`, uniqueKey('E5'));
    const ctx = await contextSignedInAs(browser, pat11, BASE_URL);
    try {
      const page = await ctx.newPage();
      await page.route('**/api/projects', (route) => route.abort('failed'));

      await page.goto('/app/focus');
      // Every page mounts unconditionally (hidden or not) - a plain
      // getByText() ignores the `hidden` attribute and matches all of
      // them at once, unlike getByRole() which the accessibility tree
      // already excludes hidden content from. Scoped to the one page
      // actually showing right now.
      await expect(page.locator('#p-focus').getByText('Couldn\u2019t load your projects.')).toBeVisible({ timeout: 10000 });
      await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();

      await page.goto('/app/notes');
      await expect(page.locator('#p-notes').getByText('Couldn\u2019t load your notes.')).toBeVisible({ timeout: 10000 });
      await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
      await expect(page.locator('#p-notes').getByText('No notes yet.')).toHaveCount(0);
    } finally {
      await ctx.close();
    }
  });
});

test.describe('E7: a Viewer is never offered in "Assigned to"', () => {
  test('a Viewer is left off the list, but keeps showing once already assigned', async ({ browser }) => {
    const projectName = `E7 Project ${Date.now()}`;
    const project = await createProject(anna, projectName, uniqueKey('E7'));
    const columnId = project.columns[0].id;
    // Clara joins as an ordinary Member first - a Viewer can't be
    // assigned a task server-side at all (tasks.routes.ts), so the only
    // way "already assigned, then became a Viewer" happens is a role
    // change *after* the assignment, never at invite time.
    const memberToken = await inviteByEmail(anna, project.id, clara.email, 'MEMBER');
    await acceptInviteByToken(clara, memberToken);

    const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:5001';
    const preAssignedTitle = `E7 pre-assigned ${Date.now()}`;
    const preAssignedRes = await fetch(`${BACKEND_URL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${anna.token}` },
      body: JSON.stringify({ projectId: project.id, columnId, title: preAssignedTitle, assigneeId: clara.userId }),
    });
    expect(preAssignedRes.ok).toBe(true);

    const roleRes = await fetch(`${BACKEND_URL}/api/team/projects/${project.id}/members/${clara.userId}/role`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${anna.token}` },
      body: JSON.stringify({ role: 'VIEWER' }),
    });
    expect(roleRes.ok).toBe(true);

    const freeTitle = `E7 free ${Date.now()}`;
    await fetch(`${BACKEND_URL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${anna.token}` },
      body: JSON.stringify({ projectId: project.id, columnId, title: freeTitle }),
    });

    const ctx = await contextSignedInAs(browser, anna, BASE_URL);
    try {
      const page = await ctx.newPage();
      await page.goto('/app/projects');
      await page.getByRole('button', { name: `Open ${projectName}` }).click();
      await expect(page.locator('#pn')).toHaveText(projectName, { timeout: 15000 });

      // A task with no assignee: Clara (a Viewer) is nowhere in the list.
      await page.locator('article.card').filter({ hasText: freeTitle }).click();
      const freeOptions = await page.locator('#tw option').allTextContents();
      expect(freeOptions.some((o) => o.toLowerCase().includes('clara'))).toBe(false);
      await page.keyboard.press('Escape');

      // A task already assigned to Clara before she became a Viewer:
      // her name is still right there, not silently dropped.
      await page.locator('article.card').filter({ hasText: preAssignedTitle }).click();
      const selectedLabel = await page.locator('#tw').evaluate((el: HTMLSelectElement) => el.selectedOptions[0]?.textContent);
      expect(selectedLabel?.toLowerCase()).toContain('clara');
      const assignedOptions = await page.locator('#tw option').allTextContents();
      expect(assignedOptions.some((o) => o.toLowerCase().includes('clara'))).toBe(true);
    } finally {
      await ctx.close();
    }
  });
});

test.describe('F1: a change made right after creating something is not lost', () => {
  const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:5001';

  test('moving a task right after creating it still reaches the server, even with a slow create', async ({ browser }) => {
    const ctx = await contextSignedInAs(browser, anna, BASE_URL);
    try {
      const projectName = `F1 Move Project ${Date.now()}`;
      const project = await createProject(anna, projectName, uniqueKey('F1M'));
      const page = await ctx.newPage();
      await page.goto('/app/projects');
      await page.getByRole('button', { name: `Open ${projectName}` }).click();
      await expect(page.locator('#pn')).toHaveText(projectName, { timeout: 15000 });

      // Only the create itself is slow - everything else is normal speed,
      // same as the person's own repro.
      await page.route('**/api/tasks', async (route) => {
        if (route.request().method() === 'POST') await new Promise((r) => setTimeout(r, 1500));
        await route.continue();
      });

      const title = `F1 move ${Date.now()}`;
      await page.getByRole('button', { name: 'Add a task to To do' }).click();
      await page.getByLabel('New task in To do').fill(title);
      await page.getByLabel('New task in To do').press('Enter');

      // The optimistic card appears at once, long before the delayed
      // create's own response - move it right away, while its real id is
      // still unknown.
      const card = page.locator('article.card').filter({ hasText: title });
      await expect(card).toHaveCount(1);
      await card.focus();
      await page.keyboard.press('ArrowRight');
      await expect(page.locator('.sheet[data-c="1"] article.card').filter({ hasText: title })).toHaveCount(1);

      // Give the delayed create, and the move queued behind it, time to
      // actually land on the server.
      await page.waitForTimeout(3000);

      const res = await fetch(`${BACKEND_URL}/api/projects/${project.id}`, {
        headers: { Authorization: `Bearer ${anna.token}` },
      });
      const { project: serverProject } = await res.json();
      const columns = [...serverProject.columns].sort((a: any, b: any) => a.position - b.position);
      expect(columns[0].tasks.some((t: any) => t.title === title)).toBe(false);
      expect(columns[1].tasks.some((t: any) => t.title === title)).toBe(true);

      // Survives a refresh too, not just the live optimistic state.
      await page.reload();
      await expect(page.locator('.sheet[data-c="1"] article.card').filter({ hasText: title })).toHaveCount(1, {
        timeout: 10000,
      });
    } finally {
      await ctx.close();
    }
  });

  test('setting priority right after creating a task still reaches the server, even with a slow create', async ({
    browser,
  }) => {
    const ctx = await contextSignedInAs(browser, anna, BASE_URL);
    try {
      const projectName = `F1 Priority Project ${Date.now()}`;
      const project = await createProject(anna, projectName, uniqueKey('F1P'));
      const page = await ctx.newPage();
      await page.goto('/app/projects');
      await page.getByRole('button', { name: `Open ${projectName}` }).click();
      await expect(page.locator('#pn')).toHaveText(projectName, { timeout: 15000 });

      await page.route('**/api/tasks', async (route) => {
        if (route.request().method() === 'POST') await new Promise((r) => setTimeout(r, 1500));
        await route.continue();
      });

      const title = `F1 priority ${Date.now()}`;
      await page.getByRole('button', { name: 'Add a task to To do' }).click();
      await page.getByLabel('New task in To do').fill(title);
      await page.getByLabel('New task in To do').press('Enter');

      const card = page.locator('article.card').filter({ hasText: title });
      await expect(card).toHaveCount(1);
      await card.click();
      await page.locator('#task').getByLabel('Priority').selectOption('High');
      await page.keyboard.press('Escape');

      await page.waitForTimeout(3000);

      const res = await fetch(`${BACKEND_URL}/api/projects/${project.id}`, {
        headers: { Authorization: `Bearer ${anna.token}` },
      });
      const { project: serverProject } = await res.json();
      const task = serverProject.columns.flatMap((c: any) => c.tasks).find((t: any) => t.title === title);
      expect(task).toBeTruthy();
      expect(task.priority).toBe('HIGH');
    } finally {
      await ctx.close();
    }
  });

  test('making a just-created shared note private still reaches the server, even with a slow create', async ({
    browser,
  }) => {
    const ctx = await contextSignedInAs(browser, anna, BASE_URL);
    try {
      const page = await ctx.newPage();
      await page.goto('/app/notes');

      await page.route('**/api/notes', async (route) => {
        if (route.request().method() === 'POST') await new Promise((r) => setTimeout(r, 1500));
        await route.continue();
      });

      const title = `F1 note ${Date.now()}`;
      await page.getByRole('button', { name: 'New note' }).click();
      const dialog = page.locator('dialog#nd');
      await dialog.getByPlaceholder('Title').fill(title);
      await dialog.getByPlaceholder('Write it down').fill('Starts shared.');
      await dialog.getByRole('button', { name: 'Save' }).click();
      const wall = page.locator('#wall');
      await expect(wall.getByText(title)).toBeVisible();

      // Reopen it at once and make it private, well before the delayed
      // create's own response has come back with the note's real id.
      await wall.getByText(title).click();
      await expect(dialog.getByPlaceholder('Title')).toHaveValue(title);
      const shareCheckbox = dialog.getByLabel('Share with my team');
      await expect(shareCheckbox).toBeChecked();
      await shareCheckbox.uncheck();
      await dialog.getByRole('button', { name: 'Save' }).click();
      await expect(wall.getByText(title)).toBeVisible();

      // Give the delayed create, and the privacy edit queued behind it,
      // time to actually land on the server.
      await page.waitForTimeout(3000);

      const notesRes = await fetch(`${BACKEND_URL}/api/notes`, {
        headers: { Authorization: `Bearer ${anna.token}` },
      });
      const { notes } = await notesRes.json();
      const saved = notes.find((n: any) => n.title === title);
      expect(saved).toBeTruthy();
      expect(saved.isPrivate).toBe(true);
    } finally {
      await ctx.close();
    }
  });

  test('C12 again, with a slow create: dragging a card to land after one still being created lands it there, not at the top', async ({
    browser,
  }) => {
    const ctxAnna = await contextSignedInAs(browser, anna, BASE_URL);
    const ctxBen = await contextSignedInAs(browser, ben, BASE_URL);
    try {
      const projectName = `F1 Drag Project ${Date.now()}`;
      const project = await createProject(anna, projectName, uniqueKey('F1D'));
      const token = await inviteByEmail(anna, project.id, ben.email, 'MEMBER');
      await acceptInviteByToken(ben, token);

      const pageAnna = await ctxAnna.newPage();
      await pageAnna.goto('/app/projects');
      await pageAnna.getByRole('button', { name: `Open ${projectName}` }).click();

      const pageBen = await ctxBen.newPage();
      await pageBen.goto('/app/projects');
      await pageBen.getByRole('button', { name: `Open ${projectName}` }).click();
      await pageBen.waitForTimeout(1000);

      await pageAnna.route('**/api/tasks', async (route) => {
        if (route.request().method() === 'POST') await new Promise((r) => setTimeout(r, 700));
        await route.continue();
      });

      const titleA = `F1 Drag A ${Date.now()}`;
      const titleB = `F1 Drag B ${Date.now()}`;
      const titleC = `F1 Drag C ${Date.now()}`;
      // Created back to back, with no wait between them - C's real id is
      // still unknown (the 700ms delay on its own create hasn't resolved)
      // when the drag below happens.
      for (const title of [titleA, titleB, titleC]) {
        await pageAnna.getByRole('button', { name: 'Add a task to To do' }).click();
        await pageAnna.getByLabel('New task in To do').fill(title);
        await pageAnna.getByLabel('New task in To do').press('Enter');
        await expect(pageAnna.locator('article.card').filter({ hasText: title })).toHaveCount(1);
      }
      const listAnna = pageAnna.locator('.sheet[data-c="0"] .list');
      const listBen = pageBen.locator('.sheet[data-c="0"] .list');
      await expect(listAnna.locator('article.card b')).toHaveText([titleC, titleB, titleA]);

      // Drag A to land right after C, while C is still being created.
      const cardA = pageAnna.locator('article.card').filter({ hasText: titleA });
      const cardC = pageAnna.locator('article.card').filter({ hasText: titleC });
      const aBox = (await cardA.boundingBox())!;
      const cBox = (await cardC.boundingBox())!;
      await pageAnna.mouse.move(aBox.x + aBox.width / 2, aBox.y + aBox.height / 2);
      await pageAnna.mouse.down();
      await pageAnna.mouse.move(aBox.x + aBox.width / 2, aBox.y + aBox.height / 2 - 20, { steps: 5 });
      await pageAnna.mouse.move(cBox.x + cBox.width / 2, cBox.y + cBox.height + 2, { steps: 10 });
      await pageAnna.mouse.up();

      await expect(listAnna.locator('article.card b')).toHaveText([titleC, titleA, titleB], { timeout: 10000 });
      await expect(listBen.locator('article.card b')).toHaveText([titleC, titleA, titleB], { timeout: 10000 });

      await pageAnna.reload();
      await expect(pageAnna.locator('.sheet[data-c="0"] .list article.card b')).toHaveText([titleC, titleA, titleB], {
        timeout: 10000,
      });
    } finally {
      await ctxAnna.close();
      await ctxBen.close();
    }
  });
});

test.describe('F2: the desk animation being interrupted never leaves the screen stuck', () => {
  test('signing back in while the desk is still animating away ends on a clickable board, not a stuck desk', async ({
    browser,
  }) => {
    const ctx = await contextSignedInAs(browser, anna, BASE_URL);
    try {
      const page = await ctx.newPage();
      await page.goto('/app/board');
      await expect(page.locator('button.pj')).toBeVisible({ timeout: 15000 });

      await page.getByRole('button', { name: 'Your account' }).click();
      await page.locator('.pop.mm').getByRole('button', { name: 'Settings' }).click();
      await expect(page).toHaveURL(/\/app\/settings/, { timeout: 10000 });
      await page.getByRole('tab', { name: 'Account' }).click();

      // Sign out starts the desk's own ~800ms "leave" camera animation.
      // Signing back in well before it finishes used to just get dropped -
      // answer the login request at once, with Anna's own real token, so
      // the sign-in reliably lands inside that 800ms window regardless of
      // how fast this machine's own bcrypt check happens to run.
      await page.route('**/api/auth/login', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            message: 'Login successful',
            user: { id: anna.userId, email: anna.email, firstName: 'anna', lastName: 'Tester', role: 'MEMBER', avatar: null },
            token: anna.token,
          }),
        })
      );
      await page.getByRole('button', { name: 'Sign out' }).click();
      await expect(page).toHaveURL('/', { timeout: 10000 });

      await page.locator('[data-login]').first().click();
      // Past the dialog's own entrance animation, so the clicks below
      // aren't themselves waiting on it - the only thing left in the
      // budget is the desk's own 800ms "leave".
      await page.locator('dialog#lg').evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
      await page.locator('input[name="email"]').fill(anna.email);
      await page.locator('input[name="password"]').fill(anna.password);
      await page.locator('dialog#lg').getByRole('button', { name: /^log in$/i }).click();
      await expect(page).toHaveURL(/\/app\/board/, { timeout: 15000 });

      // Give both animations - the interrupted leave and the queued
      // enter - every chance to actually finish settling.
      await page.waitForTimeout(2500);

      await expect(page.locator('#home')).toBeHidden();
      // Not just present in the DOM - actually clickable, not covered by
      // a desk that silently stopped responding to the route.
      await page.locator('button.pj').click({ timeout: 5000 });
      await expect(page.locator('.pop.pm')).toBeVisible();
    } finally {
      await ctx.close();
    }
  });

  test('going back while the desk is still flying into the app ends on a visible, clickable desk, not a stuck app', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.locator('.yb.try')).toBeVisible();

    // "Try demo"/"Open my board" starts the desk's own ~900ms "enter"
    // camera animation. Going back well before it finishes used to just
    // get dropped.
    await page.locator('.yb.try').click();
    await expect(page).toHaveURL(/\/app\/board/, { timeout: 10000 });
    await page.waitForTimeout(200);
    await page.goBack();
    await expect(page).toHaveURL('/', { timeout: 10000 });

    // Give both animations - the interrupted enter and the queued leave -
    // every chance to actually finish settling.
    await page.waitForTimeout(2500);

    await expect(page.locator('#home')).toBeVisible();
    await expect(page.locator('#wrap')).not.toHaveClass(/show/);
    // Actually clickable, not covered by an app that silently stopped
    // responding to the route.
    await page.locator('.yb.try').click({ timeout: 5000 });
    await expect(page).toHaveURL(/\/app\/board/, { timeout: 10000 });
  });
});

test.describe('F3: a note form still open after its own create resolves saves under the real id, not a stale temporary one', () => {
  test('making a just-created shared note private, saved after the create has already answered, actually makes it private on the server', async ({
    browser,
  }) => {
    const ctx = await contextSignedInAs(browser, anna, BASE_URL);
    try {
      const page = await ctx.newPage();
      await page.route('**/api/notes', async (route) => {
        if (route.request().method() === 'POST') await new Promise((r) => setTimeout(r, 900));
        await route.continue();
      });
      await page.goto('/app/notes');
      const title = `F3 note ${Date.now()}`;
      const createResponse = page.waitForResponse((res) => res.url().endsWith('/api/notes') && res.request().method() === 'POST');
      await page.getByRole('button', { name: 'New note' }).click();
      const dialog = page.locator('dialog#nd');
      await dialog.getByPlaceholder('Title').fill(title);
      await dialog.getByPlaceholder('Write it down').fill('Starts shared.');
      await dialog.getByRole('button', { name: 'Save' }).click();
      const wall = page.locator('#wall');
      await expect(wall.getByText(title)).toBeVisible();

      // Reopen it at once - the delayed create may well still be in
      // flight, so this form opens on the note's temporary id.
      await wall.getByText(title).click();
      await expect(dialog.getByPlaceholder('Title')).toHaveValue(title);
      const shareCheckbox = dialog.getByLabel('Share with my team');
      await expect(shareCheckbox).toBeChecked();
      await shareCheckbox.uncheck();

      // Now wait until the create has actually answered - the real id
      // swaps in under this still-open form before Save is ever pressed.
      const createRes = await createResponse;
      expect(createRes.status()).toBe(201);

      const [patchRes] = await Promise.all([
        page.waitForResponse((res) => /\/api\/notes\/[^/]+$/.test(res.url()) && res.request().method() === 'PATCH'),
        dialog.getByRole('button', { name: 'Save' }).click(),
      ]);
      expect(patchRes.status()).toBe(200);

      const notesRes = await fetch(`${process.env.BACKEND_URL || 'http://localhost:5001'}/api/notes`, {
        headers: { Authorization: `Bearer ${anna.token}` },
      });
      const { notes } = await notesRes.json();
      const saved = notes.find((n: any) => n.title === title);
      expect(saved).toBeTruthy();
      expect(saved.isPrivate).toBe(true);
    } finally {
      await ctx.close();
    }
  });

  test('deleting a just-created note, after the create has already answered while it is still open, actually deletes it', async ({ browser }) => {
    const ctx = await contextSignedInAs(browser, anna, BASE_URL);
    try {
      const page = await ctx.newPage();
      await page.route('**/api/notes', async (route) => {
        if (route.request().method() === 'POST') await new Promise((r) => setTimeout(r, 900));
        await route.continue();
      });
      await page.goto('/app/notes');
      const title = `F3 delete ${Date.now()}`;
      const createResponse = page.waitForResponse((res) => res.url().endsWith('/api/notes') && res.request().method() === 'POST');
      await page.getByRole('button', { name: 'New note' }).click();
      const dialog = page.locator('dialog#nd');
      await dialog.getByPlaceholder('Title').fill(title);
      await dialog.getByPlaceholder('Write it down').fill('Soon deleted.');
      await dialog.getByRole('button', { name: 'Save' }).click();
      const wall = page.locator('#wall');
      await expect(wall.getByText(title)).toBeVisible();

      await wall.getByText(title).click();
      await expect(dialog.getByPlaceholder('Title')).toHaveValue(title);

      const createRes = await createResponse;
      expect(createRes.status()).toBe(201);

      const [deleteRes] = await Promise.all([
        page.waitForResponse((res) => /\/api\/notes\/[^/]+$/.test(res.url()) && res.request().method() === 'DELETE'),
        (async () => {
          await dialog.getByRole('button', { name: 'Delete' }).click();
          await page.locator('dialog.slipd[open]').getByRole('button', { name: 'Delete', exact: true }).click();
        })(),
      ]);
      expect(deleteRes.status()).toBe(200);
      await expect(wall.getByText(title)).toHaveCount(0);

      const notesRes = await fetch(`${process.env.BACKEND_URL || 'http://localhost:5001'}/api/notes`, {
        headers: { Authorization: `Bearer ${anna.token}` },
      });
      const { notes } = await notesRes.json();
      expect(notes.some((n: any) => n.title === title)).toBe(false);
    } finally {
      await ctx.close();
    }
  });
});

test.describe('F4: a task added to a brand new project is not lost', () => {
  test('adding a task right after creating its project still reaches the server, even with a slow project create', async ({ browser }) => {
    const fresh = await registerAccount('f4fresh');
    const ctx = await contextSignedInAs(browser, fresh, BASE_URL);
    try {
      const page = await ctx.newPage();
      await page.route('**/api/projects', async (route) => {
        if (route.request().method() === 'POST') await new Promise((r) => setTimeout(r, 1500));
        await route.continue();
      });
      await page.goto('/app/board');
      await expect(page.getByRole('heading', { name: 'Name your first project.' })).toBeVisible();
      await page.getByRole('button', { name: 'New project' }).click();
      const dialog = page.locator('dialog.slipd[open]');
      const projectName = `F4 Project ${Date.now()}`;
      await dialog.locator('input').fill(projectName);
      await dialog.getByRole('button', { name: 'Create' }).click();
      await expect(page.locator('#board')).toBeVisible();

      // The project create is still in flight - add a task right away,
      // while its real server id is still unknown.
      const title = `F4 task ${Date.now()}`;
      await page.getByRole('button', { name: 'Add a task to To do' }).click();
      await page.getByLabel('New task in To do').fill(title);
      await page.getByLabel('New task in To do').press('Enter');
      await expect(page.locator('article.card').filter({ hasText: title })).toHaveCount(1);

      // Give the delayed project create, and the task create queued
      // behind it, time to actually land on the server.
      await page.waitForTimeout(3500);

      await page.reload();
      await expect(page.locator('article.card').filter({ hasText: title })).toHaveCount(1, { timeout: 10000 });
    } finally {
      await ctx.close();
    }
  });
});

test.describe('F5: a task whose number changes right under its own open panel stays open, with its address and whatever was being typed intact', () => {
  test('typing a description right as a task gets renumbered keeps the panel open, the text, and the cursor', async ({ browser }) => {
    const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:5001';
    const ctx = await contextSignedInAs(browser, anna, BASE_URL);
    try {
      const projectName = `F5 Project ${Date.now()}`;
      const project = await createProject(anna, projectName, uniqueKey('F5'));
      const page = await ctx.newPage();
      await page.goto('/app/projects');
      await page.getByRole('button', { name: `Open ${projectName}` }).click();
      await expect(page.locator('#pn')).toHaveText(projectName, { timeout: 15000 });

      // Create and delete a task first, so the server's own counter for
      // this project sits above whatever the client would otherwise
      // guess next - then reload so the client forgets it ever saw that
      // task and goes back to guessing from scratch.
      const throwaway = `F5 throwaway ${Date.now()}`;
      await page.getByRole('button', { name: 'Add a task to To do' }).click();
      await page.getByLabel('New task in To do').fill(throwaway);
      await page.getByLabel('New task in To do').press('Enter');
      await expect(page.locator('article.card').filter({ hasText: throwaway })).toHaveCount(1);
      await page.locator('article.card').filter({ hasText: throwaway }).click();
      await page.getByRole('button', { name: 'Delete task' }).click();
      await page.getByRole('button', { name: 'Delete', exact: true }).click();
      await expect(page.locator('article.card').filter({ hasText: throwaway })).toHaveCount(0);
      await page.reload();
      await expect(page.locator('#pn')).toHaveText(projectName, { timeout: 15000 });

      await page.route('**/api/tasks', async (route) => {
        if (route.request().method() === 'POST') await new Promise((r) => setTimeout(r, 900));
        await route.continue();
      });

      const title = `F5 renumbered ${Date.now()}`;
      await page.getByRole('button', { name: 'Add a task to To do' }).click();
      await page.getByLabel('New task in To do').fill(title);
      await page.getByLabel('New task in To do').press('Enter');
      const card = page.locator('article.card').filter({ hasText: title });
      await expect(card).toHaveCount(1);

      // Open it and start typing at once - its number is still the
      // client's guess (1, since the only other task was deleted and
      // the page just reloaded), which the server's real answer (above
      // the deleted task's own number) is about to replace underneath.
      await card.click();
      const urlBeforeAnswer = page.url();
      const description = page.locator('#task').getByPlaceholder('Add a description');
      await description.click();
      const typed = 'typing right as the number changes';
      await description.pressSequentially(typed, { delay: 20 });

      // Give the delayed create - and the renumber it triggers - time to
      // actually land.
      await page.waitForTimeout(1500);

      // The panel is still the one open (never closed and reopened), the
      // address followed the renumber (not stuck on the old number, and
      // not a fresh history entry), and the text and focus were never
      // disturbed by it.
      await expect(page.locator('#task')).toBeVisible();
      expect(page.url()).not.toBe(urlBeforeAnswer);
      await expect(page).toHaveURL(/\?task=\d+$/);
      await expect(description).toHaveValue(typed);
      await expect(description).toBeFocused();

      // Blurring now saves it under whatever the task's current (real)
      // id actually is - never lost, never sent against the old one.
      await page.locator('#task .top span').click();
      await page.waitForTimeout(500);

      const res = await fetch(`${BACKEND_URL}/api/projects/${project.id}`, {
        headers: { Authorization: `Bearer ${anna.token}` },
      });
      const { project: serverProject } = await res.json();
      const serverTask = serverProject.columns.flatMap((c: any) => c.tasks).find((t: any) => t.title === title);
      expect(serverTask).toBeTruthy();
      expect(serverTask.description).toBe(typed);
    } finally {
      await ctx.close();
    }
  });
});

const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:5001';

async function serverProjectOf(account: TestAccount, projectId: string) {
  const res = await fetch(`${BACKEND_URL}/api/projects/${projectId}`, { headers: { Authorization: `Bearer ${account.token}` } });
  const { project } = await res.json();
  return project as { columns: Array<{ id: string; tasks: any[] }> };
}

function serverTaskByTitle(project: { columns: Array<{ tasks: any[] }> }, title: string) {
  return project.columns.flatMap((c) => c.tasks).find((t: any) => t.title === title);
}

test.describe('G1: two people creating at the same moment never cross-contaminate each other\u2019s task', () => {
  test("Ben's task appears for both while Anna's own create is still waiting, and changing each one afterward (priority, title) lands on the right task", async ({
    browser,
  }) => {
    const projectName = `G1a Project ${Date.now()}`;
    const project = await createProject(anna, projectName, uniqueKey('G1A'));
    const token = await inviteByEmail(anna, project.id, ben.email, 'MEMBER');
    await acceptInviteByToken(ben, token);

    const ownerCtx = await contextSignedInAs(browser, anna, BASE_URL);
    const colleagueCtx = await contextSignedInAs(browser, ben, BASE_URL);
    try {
      const ownerPage = await ownerCtx.newPage();
      const colleaguePage = await colleagueCtx.newPage();
      await ownerPage.route('**/api/tasks', async (route) => {
        if (route.request().method() === 'POST') await new Promise((r) => setTimeout(r, 1200));
        await route.continue();
      });
      await ownerPage.goto(`/app/board/${project.key}`);
      await colleaguePage.goto(`/app/board/${project.key}`);
      await expect(ownerPage.locator('#board')).toBeVisible();
      await expect(colleaguePage.locator('#board')).toBeVisible();

      const annaTitle = `Anna task ${Date.now()}`;
      const benTitle = `Other task ${Date.now()}`;

      const annaCreateResponse = ownerPage.waitForResponse(
        (res) => res.url().endsWith('/api/tasks') && res.request().method() === 'POST'
      );
      await ownerPage.getByRole('button', { name: 'Add a task to To do' }).click();
      await ownerPage.getByLabel('New task in To do').fill(annaTitle);
      // Fire Anna's create and wait only until it's actually on the wire
      // (the route above is what delays the *response*, not the
      // request) - that's the moment Ben's own create below has to land
      // in, for Anna's create to still be "waiting" when Ben's
      // task-created event reaches her.
      await Promise.all([
        ownerPage.waitForRequest((req) => req.url().endsWith('/api/tasks') && req.method() === 'POST'),
        ownerPage.getByLabel('New task in To do').press('Enter'),
      ]);

      const [benRes] = await Promise.all([
        colleaguePage.waitForResponse((res) => res.url().endsWith('/api/tasks') && res.request().method() === 'POST'),
        (async () => {
          await colleaguePage.getByRole('button', { name: 'Add a task to To do' }).click();
          await colleaguePage.getByLabel('New task in To do').fill(benTitle);
          await colleaguePage.getByLabel('New task in To do').press('Enter');
        })(),
      ]);
      expect(benRes.status()).toBe(201);

      const annaRes = await annaCreateResponse;
      expect(annaRes.status()).toBe(201);

      // Both people end up seeing both tasks - not just their own, and
      // not one silently standing in for the other.
      await expect(ownerPage.locator('#board').getByText(annaTitle)).toBeVisible();
      await expect(ownerPage.locator('#board').getByText(benTitle)).toBeVisible({ timeout: 15000 });
      await expect(colleaguePage.locator('#board').getByText(annaTitle)).toBeVisible({ timeout: 15000 });
      await expect(colleaguePage.locator('#board').getByText(benTitle)).toBeVisible();

      // Anna changes Ben's task's priority...
      await ownerPage.locator('article.card').filter({ hasText: benTitle }).click();
      await expect(ownerPage.locator('#task')).toBeVisible();
      await ownerPage.locator('#tp').selectOption('Urgent');
      await ownerPage.locator('#task').getByRole('button', { name: 'Close task' }).click();

      // ...and renames her own.
      const renamedAnnaTitle = `${annaTitle} renamed`;
      await ownerPage.locator('article.card').filter({ hasText: annaTitle }).click();
      await expect(ownerPage.locator('#task')).toBeVisible();
      const titleInput = ownerPage.locator('#task .tt');
      await titleInput.fill(renamedAnnaTitle);
      await titleInput.blur();
      await ownerPage.waitForTimeout(500);

      const serverProject = await serverProjectOf(anna, project.id);
      const benTask = serverTaskByTitle(serverProject, benTitle);
      const annaTask = serverTaskByTitle(serverProject, renamedAnnaTitle);
      expect(benTask).toBeTruthy();
      expect(annaTask).toBeTruthy();
      expect(benTask.priority).toBe('URGENT');
      expect(annaTask.priority).toBe('MEDIUM');
      // Confirms the title change above actually hit Anna's own task,
      // not Ben's - his is still under its original title entirely.
      expect(serverTaskByTitle(serverProject, benTitle).title).toBe(benTitle);
    } finally {
      await ownerCtx.close();
      await colleagueCtx.close();
    }
  });

  test("Anna's task appears for both while Ben's own create is still waiting, and a move/delete afterward lands on the right task", async ({
    browser,
  }) => {
    const projectName = `G1b Project ${Date.now()}`;
    const project = await createProject(anna, projectName, uniqueKey('G1B'));
    const token = await inviteByEmail(anna, project.id, ben.email, 'MEMBER');
    await acceptInviteByToken(ben, token);

    const ownerCtx = await contextSignedInAs(browser, anna, BASE_URL);
    const colleagueCtx = await contextSignedInAs(browser, ben, BASE_URL);
    try {
      const ownerPage = await ownerCtx.newPage();
      const colleaguePage = await colleagueCtx.newPage();
      // This time it's Ben's own create that's slow.
      await colleaguePage.route('**/api/tasks', async (route) => {
        if (route.request().method() === 'POST') await new Promise((r) => setTimeout(r, 1200));
        await route.continue();
      });
      await ownerPage.goto(`/app/board/${project.key}`);
      await colleaguePage.goto(`/app/board/${project.key}`);
      await expect(ownerPage.locator('#board')).toBeVisible();
      await expect(colleaguePage.locator('#board')).toBeVisible();

      const benTitle = `Ben task ${Date.now()}`;
      const annaTitle = `Anna task ${Date.now()}`;

      const benCreateResponse = colleaguePage.waitForResponse(
        (res) => res.url().endsWith('/api/tasks') && res.request().method() === 'POST'
      );
      await colleaguePage.getByRole('button', { name: 'Add a task to To do' }).click();
      await colleaguePage.getByLabel('New task in To do').fill(benTitle);
      await Promise.all([
        colleaguePage.waitForRequest((req) => req.url().endsWith('/api/tasks') && req.method() === 'POST'),
        colleaguePage.getByLabel('New task in To do').press('Enter'),
      ]);

      const [annaRes] = await Promise.all([
        ownerPage.waitForResponse((res) => res.url().endsWith('/api/tasks') && res.request().method() === 'POST'),
        (async () => {
          await ownerPage.getByRole('button', { name: 'Add a task to To do' }).click();
          await ownerPage.getByLabel('New task in To do').fill(annaTitle);
          await ownerPage.getByLabel('New task in To do').press('Enter');
        })(),
      ]);
      expect(annaRes.status()).toBe(201);
      const benRes = await benCreateResponse;
      expect(benRes.status()).toBe(201);

      await expect(ownerPage.locator('#board').getByText(annaTitle)).toBeVisible();
      await expect(ownerPage.locator('#board').getByText(benTitle)).toBeVisible({ timeout: 15000 });
      await expect(colleaguePage.locator('#board').getByText(annaTitle)).toBeVisible({ timeout: 15000 });
      await expect(colleaguePage.locator('#board').getByText(benTitle)).toBeVisible();

      // Ben moves Anna's task to "In progress" (focus + arrow key, same
      // as the viewer-rollback test above).
      const annaCard = colleaguePage.locator('article.card').filter({ hasText: annaTitle });
      await annaCard.focus();
      await colleaguePage.keyboard.press('ArrowRight');
      await expect(colleaguePage.locator('.sheet[data-c="1"]').filter({ hasText: annaTitle })).toBeVisible();

      // Anna deletes Ben's task.
      await ownerPage.locator('article.card').filter({ hasText: benTitle }).click();
      await expect(ownerPage.locator('#task')).toBeVisible();
      await ownerPage.getByRole('button', { name: 'Delete task' }).click();
      await ownerPage.getByRole('button', { name: 'Delete', exact: true }).click();
      await ownerPage.waitForTimeout(500);

      const serverProject = await serverProjectOf(anna, project.id);
      const annaTask = serverTaskByTitle(serverProject, annaTitle);
      const benTask = serverTaskByTitle(serverProject, benTitle);
      expect(annaTask).toBeTruthy();
      // "In progress" is whichever column id Anna's task now sits in -
      // must differ from its original "To do" column.
      const toDoColumnId = [...project.columns].sort((a: any, b: any) => a.position - b.position)[0].id;
      expect(annaTask.columnId).not.toBe(toDoColumnId);
      expect(benTask).toBeFalsy();
    } finally {
      await ownerCtx.close();
      await colleagueCtx.close();
    }
  });
});

test.describe('G2: two creates in a row by the same person, whose answers arrive in the opposite order', () => {
  test('the slower-to-answer first task and the faster-to-answer second one each keep their own identity', async ({ browser }) => {
    const projectName = `G2 Project ${Date.now()}`;
    const project = await createProject(anna, projectName, uniqueKey('G2'));
    const ctx = await contextSignedInAs(browser, anna, BASE_URL);
    try {
      const page = await ctx.newPage();
      let callIndex = 0;
      await page.route('**/api/tasks', async (route) => {
        if (route.request().method() === 'POST') {
          callIndex += 1;
          // The first call answers slow, the second answers fast - its
          // response reaches the client first, out of order.
          await new Promise((r) => setTimeout(r, callIndex === 1 ? 1200 : 100));
        }
        await route.continue();
      });
      await page.goto(`/app/board/${project.key}`);
      await expect(page.locator('#board')).toBeVisible();

      const titleA = `Race A ${Date.now()}`;
      const titleB = `Race B ${Date.now()}`;

      const responseA = page.waitForResponse((res) => res.url().endsWith('/api/tasks') && res.request().method() === 'POST');
      await page.getByRole('button', { name: 'Add a task to To do' }).click();
      await page.getByLabel('New task in To do').fill(titleA);
      await page.getByLabel('New task in To do').press('Enter');

      const responseB = page.waitForResponse((res) => res.url().endsWith('/api/tasks') && res.request().method() === 'POST');
      await page.getByRole('button', { name: 'Add a task to To do' }).click();
      await page.getByLabel('New task in To do').fill(titleB);
      await page.getByLabel('New task in To do').press('Enter');

      const resB = await responseB;
      expect(resB.status()).toBe(201);
      const resA = await responseA;
      expect(resA.status()).toBe(201);

      await expect(page.locator('#board').getByText(titleA)).toBeVisible();
      await expect(page.locator('#board').getByText(titleB)).toBeVisible();

      // Give each one its own, distinct marker, through its own panel -
      // if either resolved under the other's real id, this would land on
      // the wrong one.
      await page.locator('article.card').filter({ hasText: titleA }).click();
      await expect(page.locator('#task')).toBeVisible();
      const descA = page.locator('#task').getByPlaceholder('Add a description');
      await descA.fill('desc for A');
      await descA.blur();
      await page.locator('#task').getByRole('button', { name: 'Close task' }).click();

      await page.locator('article.card').filter({ hasText: titleB }).click();
      await expect(page.locator('#task')).toBeVisible();
      const descB = page.locator('#task').getByPlaceholder('Add a description');
      await descB.fill('desc for B');
      await descB.blur();
      await page.waitForTimeout(500);

      const serverProject = await serverProjectOf(anna, project.id);
      const taskA = serverTaskByTitle(serverProject, titleA);
      const taskB = serverTaskByTitle(serverProject, titleB);
      expect(taskA).toBeTruthy();
      expect(taskB).toBeTruthy();
      expect(taskA.id).not.toBe(taskB.id);
      expect(taskA.description).toBe('desc for A');
      expect(taskB.description).toBe('desc for B');
    } finally {
      await ctx.close();
    }
  });
});

test.describe('G3: two people adding checklist steps to the same task at the same moment never cross-contaminate', () => {
  test("Ben's step appears for both while Anna's own add is still waiting, and ticking each one afterward ticks the right one", async ({
    browser,
  }) => {
    const projectName = `G3 Project ${Date.now()}`;
    const project = await createProject(anna, projectName, uniqueKey('G3'));
    const token = await inviteByEmail(anna, project.id, ben.email, 'MEMBER');
    await acceptInviteByToken(ben, token);

    const column = [...project.columns].sort((a: any, b: any) => a.position - b.position)[0];
    const taskTitle = `G3 shared task ${Date.now()}`;
    const taskRes = await fetch(`${BACKEND_URL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${anna.token}` },
      body: JSON.stringify({ title: taskTitle, projectId: project.id, columnId: column.id }),
    });
    const { task } = await taskRes.json();

    const ownerCtx = await contextSignedInAs(browser, anna, BASE_URL);
    const colleagueCtx = await contextSignedInAs(browser, ben, BASE_URL);
    try {
      const ownerPage = await ownerCtx.newPage();
      const colleaguePage = await colleagueCtx.newPage();
      await ownerPage.goto(`/app/board/${project.key}`);
      await colleaguePage.goto(`/app/board/${project.key}`);
      await ownerPage.locator('article.card').filter({ hasText: taskTitle }).click();
      await colleaguePage.locator('article.card').filter({ hasText: taskTitle }).click();
      await expect(ownerPage.locator('#task')).toBeVisible();
      await expect(colleaguePage.locator('#task')).toBeVisible();

      await ownerPage.route('**/api/tasks/*/checklist', async (route) => {
        if (route.request().method() === 'POST') await new Promise((r) => setTimeout(r, 1200));
        await route.continue();
      });

      const annaStep = `Anna step ${Date.now()}`;
      const benStep = `Ben step ${Date.now()}`;

      const annaAddResponse = ownerPage.waitForResponse(
        (res) => /\/api\/tasks\/[^/]+\/checklist$/.test(res.url()) && res.request().method() === 'POST'
      );
      await ownerPage.getByLabel('Add a step').fill(annaStep);
      await Promise.all([
        ownerPage.waitForRequest((req) => /\/api\/tasks\/[^/]+\/checklist$/.test(req.url()) && req.method() === 'POST'),
        ownerPage.getByLabel('Add a step').press('Enter'),
      ]);

      const [benRes] = await Promise.all([
        colleaguePage.waitForResponse((res) => /\/api\/tasks\/[^/]+\/checklist$/.test(res.url()) && res.request().method() === 'POST'),
        (async () => {
          await colleaguePage.getByLabel('Add a step').fill(benStep);
          await colleaguePage.getByLabel('Add a step').press('Enter');
        })(),
      ]);
      expect(benRes.status()).toBe(201);
      const annaRes = await annaAddResponse;
      expect(annaRes.status()).toBe(201);

      await expect(ownerPage.locator('#task .cks').getByText(annaStep)).toBeVisible();
      await expect(ownerPage.locator('#task .cks').getByText(benStep)).toBeVisible({ timeout: 15000 });
      await expect(colleaguePage.locator('#task .cks').getByText(annaStep)).toBeVisible({ timeout: 15000 });
      await expect(colleaguePage.locator('#task .cks').getByText(benStep)).toBeVisible();

      // Anna ticks Ben's step...
      await ownerPage.locator('#task .cks button').filter({ hasText: benStep }).click();
      await ownerPage.waitForTimeout(500);
      let checklistRes = await fetch(`${BACKEND_URL}/api/tasks/${task.id}/checklist`, {
        headers: { Authorization: `Bearer ${anna.token}` },
      });
      let { items } = await checklistRes.json();
      expect(items.find((i: any) => i.text === benStep).completed).toBe(true);
      expect(items.find((i: any) => i.text === annaStep).completed).toBe(false);

      // ...and Ben ticks Anna's - both end up ticked, each by the other
      // person, and neither toggle ever touched the wrong row.
      await colleaguePage.locator('#task .cks button').filter({ hasText: annaStep }).click();
      await colleaguePage.waitForTimeout(500);
      checklistRes = await fetch(`${BACKEND_URL}/api/tasks/${task.id}/checklist`, {
        headers: { Authorization: `Bearer ${anna.token}` },
      });
      items = (await checklistRes.json()).items;
      expect(items.find((i: any) => i.text === annaStep).completed).toBe(true);
      expect(items.find((i: any) => i.text === benStep).completed).toBe(true);
    } finally {
      await ownerCtx.close();
      await colleagueCtx.close();
    }
  });
});

test.describe('G4: the same person in two tabs sees their own task, step and comment live in the other', () => {
  test('a task, a checklist step, and a comment added in one tab all show up in the other without a reload', async ({ browser }) => {
    const projectName = `G4 Project ${Date.now()}`;
    const project = await createProject(anna, projectName, uniqueKey('G4'));

    const tabACtx = await contextSignedInAs(browser, anna, BASE_URL);
    const tabBCtx = await contextSignedInAs(browser, anna, BASE_URL);
    try {
      const tabA = await tabACtx.newPage();
      const tabB = await tabBCtx.newPage();
      await tabA.goto(`/app/board/${project.key}`);
      await tabB.goto(`/app/board/${project.key}`);
      await expect(tabA.locator('#board')).toBeVisible();
      await expect(tabB.locator('#board')).toBeVisible();

      // Task: created in tab A, right as its own create is still
      // waiting, must show up live in tab B - never silently swallowed
      // because tab B never asked for it.
      await tabA.route('**/api/tasks', async (route) => {
        if (route.request().method() === 'POST') await new Promise((r) => setTimeout(r, 1200));
        await route.continue();
      });
      const title = `Two-tab task ${Date.now()}`;
      const [createRes] = await Promise.all([
        tabA.waitForResponse((res) => res.url().endsWith('/api/tasks') && res.request().method() === 'POST'),
        (async () => {
          await tabA.getByRole('button', { name: 'Add a task to To do' }).click();
          await tabA.getByLabel('New task in To do').fill(title);
          await tabA.getByLabel('New task in To do').press('Enter');
        })(),
      ]);
      expect(createRes.status()).toBe(201);
      await expect(tabA.locator('#board').getByText(title)).toBeVisible();
      await expect(tabB.locator('#board').getByText(title)).toBeVisible({ timeout: 15000 });

      // Both tabs open the same task from here on.
      await tabA.locator('article.card').filter({ hasText: title }).click();
      await tabB.locator('article.card').filter({ hasText: title }).click();
      await expect(tabA.locator('#task')).toBeVisible();
      await expect(tabB.locator('#task')).toBeVisible();

      // Step: added in tab A, right as its own add is still waiting,
      // must show up live in tab B too.
      await tabA.route('**/api/tasks/*/checklist', async (route) => {
        if (route.request().method() === 'POST') await new Promise((r) => setTimeout(r, 1200));
        await route.continue();
      });
      const step = `Two-tab step ${Date.now()}`;
      const [stepRes] = await Promise.all([
        tabA.waitForResponse((res) => /\/api\/tasks\/[^/]+\/checklist$/.test(res.url()) && res.request().method() === 'POST'),
        (async () => {
          await tabA.getByLabel('Add a step').fill(step);
          await tabA.getByLabel('Add a step').press('Enter');
        })(),
      ]);
      expect(stepRes.status()).toBe(201);
      await expect(tabA.locator('#task .cks').getByText(step)).toBeVisible();
      await expect(tabB.locator('#task .cks').getByText(step)).toBeVisible({ timeout: 15000 });

      // Comment: written in tab A, must show up live in tab B - this is
      // the one a same-tab-only "it's from me, already shown" check
      // would otherwise swallow, since tab B never showed it to begin
      // with.
      const comment = `Two-tab comment ${Date.now()}`;
      await tabA.getByLabel('Write a comment').fill(comment);
      const [commentRes] = await Promise.all([
        tabA.waitForResponse((res) => /\/api\/tasks\/[^/]+\/comments$/.test(res.url()) && res.request().method() === 'POST'),
        tabA.getByRole('button', { name: 'Send' }).click(),
      ]);
      expect(commentRes.status()).toBe(201);
      await expect(tabA.locator('#task .cm').getByText(comment)).toBeVisible();
      await expect(tabB.locator('#task .cm').getByText(comment)).toBeVisible({ timeout: 15000 });
    } finally {
      await tabACtx.close();
      await tabBCtx.close();
    }
  });
});
