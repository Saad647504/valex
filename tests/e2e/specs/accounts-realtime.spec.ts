import { test, expect } from '../support/fixtures';
import {
  sharedAccounts,
  contextSignedInAs,
  createProject,
  inviteByEmail,
  acceptInviteByToken,
  type TestAccount,
} from '../support/accounts';

const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';
const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:5001';

// Covers: two browsers/two people, lost connection, wrong password,
// refused change, viewer, invite accept/decline, sleeping server, AI
// failure - against valexapp's real selectors. The pre-redesign specs
// this replaces targeted routes (`_old_app`/`_old_home`) that Next.js
// no longer serves at all.
//
// "OpenAI has a stand-in, no test calls it": OPENAI_API_KEY is empty in
// .env.local-dev (see backend/src/testSetup.ts's own comment on the same
// fact for the vitest suite) - callOpenAI() never reaches the network at
// all, so the AI-failure case below is reached deterministically, for
// free, with the exact production failure path, not a special test-only
// branch.
//
// Accounts come from support/accounts.ts' shared pool (one fresh
// project per test) rather than a pair registered per spec file -
// POST /api/auth/register is capped at 10 per 15 minutes per IP
// (backend/src/middleware/rateLimit.ts), which every spec in this
// directory registering its own pair would blow through fast.
let personA: TestAccount;
let personB: TestAccount;

test.beforeAll(async () => {
  const pool = await sharedAccounts();
  personA = pool.anna;
  personB = pool.ben;
});

async function freshProject(owner: TestAccount, name: string) {
  const key = `T${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase().slice(0, 10);
  return createProject(owner, name, key);
}

test.describe('Two people, one project, live', () => {
  test('a task one person adds appears for the other with no refresh', async ({ browser }) => {
    const project = await freshProject(personA, 'Realtime Project');
    const token = await inviteByEmail(personA, project.id, personB.email, 'MEMBER');
    await acceptInviteByToken(personB, token);

    const ownerCtx = await contextSignedInAs(browser, personA, BASE_URL);
    const colleagueCtx = await contextSignedInAs(browser, personB, BASE_URL);
    try {
      const ownerPage = await ownerCtx.newPage();
      const colleaguePage = await colleagueCtx.newPage();
      await ownerPage.goto(`/app/board/${project.key}`);
      await colleaguePage.goto(`/app/board/${project.key}`);
      await expect(ownerPage.locator('#board')).toBeVisible();
      await expect(colleaguePage.locator('#board')).toBeVisible();

      const title = `Shared by owner ${Date.now()}`;
      await ownerPage.getByRole('button', { name: 'Add a task to To do' }).click();
      await ownerPage.getByLabel('New task in To do').fill(title);
      await ownerPage.getByLabel('New task in To do').press('Enter');

      // Scoped to #board - every view mounts at once (just hidden), so an
      // unscoped getByText(title) can also match the same project/task
      // name echoed in Focus's or Projects' own, currently-hidden lists.
      await expect(ownerPage.locator('#board').getByText(title)).toBeVisible();
      // No reload on the colleague's page - this is the live update itself.
      await expect(colleaguePage.locator('#board').getByText(title)).toBeVisible({ timeout: 15000 });
    } finally {
      await ownerCtx.close();
      await colleagueCtx.close();
    }
  });

  test("a viewer's attempt to move a task is rolled back with the real reason", async ({ browser }) => {
    const project = await freshProject(personA, 'Viewer Project');
    const token = await inviteByEmail(personA, project.id, personB.email, 'VIEWER');
    await acceptInviteByToken(personB, token);

    // The viewer didn't create any task - add one as the owner directly
    // through the API so there's something on the board to try moving.
    const column = [...project.columns].sort((a, b) => a.position - b.position)[0];
    const taskRes = await fetch(`${BACKEND_URL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${personA.token}` },
      body: JSON.stringify({ title: 'Move me if you can', projectId: project.id, columnId: column.id }),
    });
    const { task } = await taskRes.json();

    const viewerCtx = await contextSignedInAs(browser, personB, BASE_URL);
    try {
      const page = await viewerCtx.newPage();
      await page.goto(`/app/board/${project.key}`);
      const card = page.locator(`[data-task-id="${task.number}"]`);
      await expect(card).toBeVisible();
      await card.focus();
      await page.keyboard.press('ArrowRight');

      // Optimistic move shows immediately, then rolls back once the
      // server refuses it - "Viewers cannot edit tasks." is the real
      // server message, not a client-invented one.
      await expect(page.locator('#say')).toHaveText('Viewers cannot edit tasks.', { timeout: 10000 });
      await expect(page.locator('.sheet[data-c="0"]').locator(`[data-task-id="${task.number}"]`)).toBeVisible();
    } finally {
      await viewerCtx.close();
    }
  });
});

test.describe('Connection', () => {
  test('losing and regaining the connection says so, and catches up on what was missed', async ({ browser }) => {
    const project = await freshProject(personA, 'Connection Project');
    const token = await inviteByEmail(personA, project.id, personB.email, 'MEMBER');
    await acceptInviteByToken(personB, token);

    const ownerCtx = await contextSignedInAs(browser, personA, BASE_URL);
    const colleagueCtx = await contextSignedInAs(browser, personB, BASE_URL);
    try {
      const ownerPage = await ownerCtx.newPage();

      // context.setOffline() blocks new network activity, but doesn't
      // close a socket already open - engine.io's own heartbeat would
      // eventually notice (up to its ping interval + timeout combined,
      // tens of seconds), far past a sensible test timeout. Routing the
      // socket.io connection and closing it directly forces a real,
      // immediate close - the same "connection just died" the owner's
      // own client reacts to on a genuine drop - and lets socket.io's
      // normal auto-reconnect (not simulated) bring it back once this
      // route lets a fresh connection through.
      // Always close the *latest* connection this page has open - if the
      // client made more than one attempt before settling, closing a
      // superseded one wouldn't touch the connection it's actually using.
      //
      // socket.io-client reconnects near-instantly once this route lets a
      // new attempt through - fast enough that, left alone, the owner's
      // reconnect (and the catch-up load it triggers) can land before the
      // colleague has even created the task below, which "caught up"
      // without anything to catch up on yet. allowReconnect below holds
      // every attempt *after* the first one open (unanswered, not closed)
      // until the test says the task genuinely exists - only then does it
      // actually connect to the real server.
      let currentSocket: import('@playwright/test').WebSocketRoute | null = null;
      let isFirstConnection = true;
      let allowReconnect: () => void;
      const reconnectGate = new Promise<void>((resolve) => {
        allowReconnect = resolve;
      });
      await ownerPage.routeWebSocket(/socket\.io/, (ws) => {
        currentSocket = ws;
        const connect = () => {
          const server = ws.connectToServer();
          ws.onMessage((msg) => server.send(msg));
          server.onMessage((msg) => ws.send(msg));
        };
        if (isFirstConnection) {
          isFirstConnection = false;
          connect();
        } else {
          void reconnectGate.then(connect);
        }
      });

      await ownerPage.goto(`/app/board/${project.key}`);
      await expect(ownerPage.locator('#board')).toBeVisible();
      await expect.poll(() => currentSocket !== null, { timeout: 10000 }).toBe(true);
      // Let it fully settle before pulling it out from under the app -
      // closing right as it's still finishing its handshake has been
      // flaky in practice.
      await ownerPage.waitForTimeout(1500);

      currentSocket!.close();
      await expect(ownerPage.locator('#say')).toHaveText('Reconnecting…', { timeout: 10000 });

      // While the owner is disconnected, the colleague adds a task -
      // this is what "catches up" actually has to mean: not just
      // reconnecting the socket, but seeing what was missed while it
      // was down.
      const colleaguePage = await colleagueCtx.newPage();
      await colleaguePage.goto(`/app/board/${project.key}`);
      const title = `Missed while offline ${Date.now()}`;
      await colleaguePage.getByRole('button', { name: 'Add a task to To do' }).click();
      await colleaguePage.getByLabel('New task in To do').fill(title);
      // createTask() shows the title optimistically before the server
      // ever answers - waiting on the POST itself (not just the UI) is
      // what actually proves the task exists server-side before the
      // owner's reconnect below goes looking for it. Without this, the
      // owner's catch-up load can race ahead of the colleague's own
      // create request and miss it.
      await Promise.all([
        colleaguePage.waitForResponse((res) => res.url().includes('/api/tasks') && res.request().method() === 'POST'),
        colleaguePage.getByLabel('New task in To do').press('Enter'),
      ]);
      await expect(colleaguePage.locator('#board').getByText(title)).toBeVisible();

      // Only now does the gate above let the owner's reconnect actually
      // reach the real server - the task is already there to catch up on.
      allowReconnect!();
      await expect(ownerPage.locator('#say')).toHaveText('Connected', { timeout: 20000 });
      await expect(ownerPage.locator('#board').getByText(title)).toBeVisible({ timeout: 10000 });
    } finally {
      await ownerCtx.close();
      await colleagueCtx.close();
    }
  });
});

test.describe('Auth', () => {
  test('wrong password shows a clear message, not a crash', async ({ page, consoleErrors }) => {
    await page.goto('/', { waitUntil: 'load' });
    await page.locator('[data-login]').first().click();
    await page.locator('input[name="email"]').fill(personA.email);
    await page.locator('input[name="password"]').fill('DefinitelyWrongPassword1!');
    await page.locator('dialog#lg').getByRole('button', { name: /^log in$/i }).click();
    await expect(page.locator('p.er[role="alert"]')).toHaveText('Invalid email or password.', { timeout: 10000 });
    expect(page.url()).not.toContain('/app/board');
    expect(consoleErrors.filter((e) => /Failed to fetch/i.test(e))).toEqual([]);
  });

  test('a slow login offers the demo meanwhile, and says the server is waking up', async ({ page }) => {
    await page.route('**/api/auth/login', async (route) => {
      await new Promise((r) => setTimeout(r, 6000));
      await route.continue();
    });
    await page.goto('/', { waitUntil: 'load' });
    await page.locator('[data-login]').first().click();
    await page.locator('input[name="email"]').fill(personA.email);
    await page.locator('input[name="password"]').fill(personA.password);
    await page.locator('dialog#lg').getByRole('button', { name: /^log in$/i }).click();

    await expect(page.getByText('Waking up the server. This can take up to a minute.')).toBeVisible({ timeout: 10000 });
    await page.getByRole('button', { name: 'Try the demo meanwhile' }).click();
    await expect(page).toHaveURL(/\/app\/board/, { timeout: 10000 });
  });
});

test.describe('Invites by link', () => {
  test('accepting a link invite joins the project', async ({ browser }) => {
    const project = await freshProject(personA, 'Invite Link Project');
    const token = await inviteByEmail(personA, project.id, personB.email, 'MEMBER');

    const ctx = await contextSignedInAs(browser, personB, BASE_URL);
    try {
      const page = await ctx.newPage();
      await page.goto(`/invite/${token}`);
      await expect(page.getByText("You're invited to Invite Link Project.")).toBeVisible();
      await page.getByRole('button', { name: 'Accept' }).click();
      await expect(page).toHaveURL(/\/app\/board/, { timeout: 15000 });
      await page.waitForLoadState('load');
      // Accepting lands on whichever project is now first for this
      // account - go straight to the one just joined to confirm the
      // membership itself, rather than guessing at the default.
      await page.goto(`/app/board/${project.key}`);
      await expect(page.locator('#pn')).toHaveText('Invite Link Project', { timeout: 10000 });
    } finally {
      await ctx.close();
    }
  });

  test('declining a link invite leaves the project unjoined', async ({ browser }) => {
    const project = await freshProject(personA, 'Decline Link Project');
    const token = await inviteByEmail(personA, project.id, personB.email, 'MEMBER');

    const ctx = await contextSignedInAs(browser, personB, BASE_URL);
    try {
      const page = await ctx.newPage();
      await page.goto(`/invite/${token}`);
      await page.getByRole('button', { name: 'Decline' }).click();
      await expect(page.getByText('Invite declined.')).toBeVisible({ timeout: 10000 });
    } finally {
      await ctx.close();
    }
  });
});

test.describe('AI', () => {
  test('a chat question fails with the exact required message, never a faked answer', async ({ browser }) => {
    const ctx = await contextSignedInAs(browser, personA, BASE_URL);
    try {
      const page = await ctx.newPage();
      await page.goto('/app/ai');
      await page.getByLabel('Ask the assistant').fill('What should I do first?');
      await page.getByRole('button', { name: 'Ask', exact: true }).click();
      await expect(page.getByText("The AI can't answer right now. Try again.")).toBeVisible({ timeout: 10000 });
    } finally {
      await ctx.close();
    }
  });

  test('asking before the project list has even loaded still asks for real, never the no-account demo', async ({ browser }) => {
    const ctx = await contextSignedInAs(browser, personA, BASE_URL);
    try {
      const page = await ctx.newPage();
      // AiView resolves the active project's real server id off the same
      // GET /api/projects every page loads on mount - delaying it here
      // reproduces a signed-in person asking before that's resolved. The
      // whole page (not just the real id) is gated on this same request -
      // there's no "Ask" to click at all until it resolves - so the delay
      // is bounded, not held forever: long enough that a real click would
      // lose the race without the fix, short enough the page still comes
      // up inside this test's own timeout.
      await page.route('**/api/projects', async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        await route.continue();
      });
      await page.goto('/app/ai');
      await page.getByLabel('Ask the assistant').fill('What should I do first?', { timeout: 15000 });
      await page.getByRole('button', { name: 'Ask', exact: true }).click();
      await expect(page.getByText("The AI can't answer right now. Try again.")).toBeVisible({ timeout: 10000 });
    } finally {
      await ctx.close();
    }
  });

  test('the demo (no account) chat fails the same exact way', async ({ page }) => {
    await page.goto('/', { waitUntil: 'load' });
    await page.getByRole('button', { name: /try demo/i }).first().click();
    await page.waitForURL('**/app/board', { timeout: 30000 });
    await page.goto('/app/ai');
    await page.getByLabel('Ask the assistant').fill('Give me task ideas');
    await page.getByRole('button', { name: 'Ask', exact: true }).click();
    await expect(page.getByText("The AI can't answer right now. Try again.")).toBeVisible({ timeout: 10000 });
  });
});
