import { test, expect } from '../support/fixtures';
import {
  sharedAccounts,
  contextSignedInAs,
  createProject,
  inviteByEmail,
  acceptInviteByToken,
  type TestAccount,
} from '../support/accounts';
import { trackUser } from '../support/cleanup-tracker';

const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';

// Runs only on the 'phone' project (see playwright.config.ts) - a golden-path
// smoke pass at phone size for the flows that matter most, not the deep edge
// cases already covered at desktop size in accounts-realtime.spec.ts and
// bugfixes.spec.ts.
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

test('demo: the board works with no account', async ({ page }) => {
  await page.goto('/', { waitUntil: 'load' });
  await page.getByRole('button', { name: /try demo/i }).first().click();
  await page.waitForURL('**/app/board', { timeout: 30000 });
  await expect(page.locator('#board')).toBeVisible();
});

test('sign up: a new account through the real form lands on the app', async ({ page }) => {
  const email = `e2e-mobile-signup-${Date.now()}@valex-test.local`;
  const password = 'TestPass123!';

  await page.goto('/', { waitUntil: 'load' });
  // The header's own [data-login] is CSS-hidden on narrow portrait layouts
  // (more.css: ".bar .acts button:not(.btn){display:none}") - the footer's
  // is the one actually usable at phone size.
  await page.locator('[data-login]').last().click();
  const dialog = page.locator('dialog#lg');
  await dialog.getByRole('button', { name: 'Create an account' }).click();

  await page.locator('input[name="firstName"]').fill('Mobile');
  await page.locator('input[name="lastName"]').fill('Signup');
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);

  const [registerRes] = await Promise.all([
    page.waitForResponse((res) => res.url().includes('/api/auth/register') && res.request().method() === 'POST'),
    dialog.getByRole('button', { name: /^create account$/i }).click(),
  ]);
  const { user } = await registerRes.json();
  trackUser(user.id, email);

  await page.waitForURL('**/app/board', { timeout: 15000 });
  // A brand-new account has no projects yet - this is the real empty
  // state, not a bug (see boardview.tsx's "Name your first project.").
  await expect(page.locator('#p-board').getByText('Name your first project.')).toBeVisible({ timeout: 10000 });
});

test('create a task, then move it - both show up for real', async ({ browser }) => {
  const project = await createProject(anna, `Mobile Smoke ${Date.now()}`, uniqueKey('MSK'));
  const ctx = await contextSignedInAs(browser, anna, BASE_URL);
  try {
    const page = await ctx.newPage();
    await page.goto(`/app/board/${project.key}`);
    await expect(page.locator('#board')).toBeVisible();

    const title = `Phone task ${Date.now()}`;
    await page.getByRole('button', { name: /add a task to to.?do/i }).click();
    await page.getByLabel(/new task in to.?do/i).fill(title);
    await page.getByLabel(/new task in to.?do/i).press('Enter');
    const taskCard = page.locator('article.card').filter({ hasText: title });
    await expect(taskCard).toBeVisible();

    // Keyboard move, not a drag gesture - a raw pointer drag is unreliable
    // under touch emulation, and the card's own aria-label says "left and
    // right arrows to move", so this is the same code path a real
    // keyboard/assistive-tech user relies on anyway.
    await taskCard.focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.sheet[data-c="1"]').getByText(title)).toBeVisible({ timeout: 10000 });
  } finally {
    await ctx.close();
  }
});

test('a second person sees a new task live, no refresh', async ({ browser }) => {
  const project = await createProject(anna, `Mobile Live ${Date.now()}`, uniqueKey('MLV'));
  const token = await inviteByEmail(anna, project.id, ben.email, 'MEMBER');
  await acceptInviteByToken(ben, token);

  const ownerCtx = await contextSignedInAs(browser, anna, BASE_URL);
  const colleagueCtx = await contextSignedInAs(browser, ben, BASE_URL);
  try {
    const ownerPage = await ownerCtx.newPage();
    const colleaguePage = await colleagueCtx.newPage();
    await ownerPage.goto(`/app/board/${project.key}`);
    await colleaguePage.goto(`/app/board/${project.key}`);
    await expect(ownerPage.locator('#board')).toBeVisible();
    await expect(colleaguePage.locator('#board')).toBeVisible();

    const title = `Live from phone ${Date.now()}`;
    await ownerPage.getByRole('button', { name: /add a task to to.?do/i }).click();
    await ownerPage.getByLabel(/new task in to.?do/i).fill(title);
    await ownerPage.getByLabel(/new task in to.?do/i).press('Enter');
    await expect(ownerPage.locator('#board').getByText(title)).toBeVisible();

    // No reload on the colleague's page - this is the live update itself.
    await expect(colleaguePage.locator('#board').getByText(title)).toBeVisible({ timeout: 15000 });
  } finally {
    await ownerCtx.close();
    await colleagueCtx.close();
  }
});

test('focus timer: starting it on your own task actually starts a session', async ({ browser }) => {
  const project = await createProject(anna, `Mobile Focus ${Date.now()}`, uniqueKey('MFC'));
  const ctx = await contextSignedInAs(browser, anna, BASE_URL);
  try {
    const page = await ctx.newPage();
    await page.goto(`/app/board/${project.key}`);
    await expect(page.locator('#board')).toBeVisible();

    // A task created through the UI is assigned to its creator by default
    // (serverstore.ts's 'DU' person key) - it's already "mine" for /app/focus
    // to pick up with no extra assignment step.
    const title = `Focus task ${Date.now()}`;
    await page.getByRole('button', { name: /add a task to to.?do/i }).click();
    await page.getByLabel(/new task in to.?do/i).fill(title);
    await page.getByLabel(/new task in to.?do/i).press('Enter');
    await expect(page.locator('#board').getByText(title)).toBeVisible();

    // A real in-app nav click, not page.goto - a full navigation reloads the
    // SPA from scratch and loses the just-set active project, since /app/focus
    // carries no project key in its own URL to restore it from. The desktop
    // topbar's own nav (.tb2) is CSS-hidden on phone width; the sidebar nav
    // becomes the bottom tab bar there instead, and stays clickable.
    await page.locator('nav[aria-label="Main"] button[data-p="focus"]').click();
    await page.waitForURL('**/app/focus');
    const startButton = page.locator('.clock button.btn');
    const finishButton = page.locator('.clock button.ln');

    // The account's focus session is a single real, server-side thing, not
    // scoped to this test's own project - clear out anything left running
    // from an earlier test or an earlier run of this same account first.
    if (await finishButton.isVisible()) await finishButton.click();
    await expect(startButton).toHaveText('Start', { timeout: 10000 });

    await startButton.click();
    await expect(startButton).toHaveText('Pause', { timeout: 10000 });

    // Leave no session running behind for the next test to trip over.
    await finishButton.click();
  } finally {
    await ctx.close();
  }
});

test('notes: a new note is saved and shows on the wall', async ({ browser }) => {
  const ctx = await contextSignedInAs(browser, anna, BASE_URL);
  try {
    const page = await ctx.newPage();
    await page.goto('/app/notes');
    const title = `Phone note ${Date.now()}`;
    await page.getByRole('button', { name: 'New note' }).click();
    const dialog = page.locator('dialog#nd');
    await dialog.getByPlaceholder('Title').fill(title);
    await dialog.getByPlaceholder('Write it down').fill('Written from the phone smoke test.');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('#wall').getByText(title)).toBeVisible({ timeout: 10000 });
  } finally {
    await ctx.close();
  }
});

test('notes: Cancel closes the note dialog without saving, on a phone with no Escape key', async ({ browser }) => {
  const ctx = await contextSignedInAs(browser, anna, BASE_URL);
  try {
    const page = await ctx.newPage();
    await page.goto('/app/notes');
    const title = `Phone cancel ${Date.now()}`;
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
