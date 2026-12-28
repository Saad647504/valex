import { createHmac } from 'crypto';
import { test, expect } from '../support/fixtures';
import { registerAccount, contextSignedInAs, createProject, inviteByEmail, acceptInviteByToken, type TestAccount } from '../support/accounts';
const { seedGithubConnection } = require('../support/githubconnection');

const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';
const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:5001';
const STANDIN_URL = process.env.GITHUB_STANDIN_URL || 'http://127.0.0.1:5556';
// Must match the GITHUB_WEBHOOK_SECRET this run's backend was started with
// (support/github-standin-server.js + the backend's own GITHUB_* env vars,
// see tests/e2e/README.md). Signing with it here, not GitHub, is exactly
// what keeps this test from ever calling the real GitHub.
const WEBHOOK_SECRET = process.env.GITHUB_WEBHOOK_SECRET || 'e2e-test-webhook-secret';

function uniqueKey(prefix: string): string {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 4)}`.toUpperCase().slice(0, 10);
}

function sign(body: string): string {
  return `sha256=${createHmac('sha256', WEBHOOK_SECRET).update(Buffer.from(body, 'utf8')).digest('hex')}`;
}

let anna: TestAccount;
let ben: TestAccount;

test.beforeAll(async () => {
  // Fresh accounts, not the shared pool: the pool's accounts have
  // accumulated many projects over the whole suite's history, and this
  // run's board load fans out one GitHub-status check per project
  // (GitHub is enabled for this run) - fine for a couple of projects,
  // needlessly slow for dozens.
  anna = await registerAccount('gh-live-anna');
  ben = await registerAccount('gh-live-ben');
});

test.describe('GitHub: a commit finishing a task moves it live for everyone watching', () => {
  test('H1: two people on the same board both see the task finish, from a signed webhook, not a page reload', async ({ browser }) => {
    const projectName = `GitHub Live Project ${Date.now()}`;
    const projectKey = uniqueKey('GH');
    const project = await createProject(anna, projectName, projectKey);
    const token = await inviteByEmail(anna, project.id, ben.email, 'MEMBER');
    await acceptInviteByToken(ben, token);

    // Seeded directly in the database, exactly as github.routes.test.ts's
    // own connect() helper does - the OAuth exchange that would normally
    // produce this row is already covered there; this test only needs it
    // to already exist.
    const repositoryId = Math.floor(Math.random() * 1_000_000_000);
    const repositoryFullName = `valex-e2e/${projectKey.toLowerCase()}-repo`;
    const installationId = String(Math.floor(Math.random() * 1_000_000));
    await seedGithubConnection({
      projectId: project.id,
      repositoryId,
      repositoryFullName,
      installationId,
      connectedById: anna.userId,
    });

    const ctxAnna = await contextSignedInAs(browser, anna, BASE_URL);
    const ctxBen = await contextSignedInAs(browser, ben, BASE_URL);
    try {
      const pageAnna = await ctxAnna.newPage();
      await pageAnna.goto(`/app/board/${projectKey}`);
      const title = `H1 task ${Date.now()}`;
      await pageAnna.getByRole('button', { name: 'Add a task to To do' }).click();
      await pageAnna.getByLabel('New task in To do').fill(title);
      await pageAnna.getByLabel('New task in To do').press('Enter');
      const card = pageAnna.locator('article.card').filter({ hasText: title });
      await expect(card).toHaveCount(1);

      // The card shows just the project key until the server assigns the
      // task its real, positive id (tasklabel.ts) - wait for that to land
      // before reading the number back out.
      const tag = card.locator('.tag');
      await expect(tag).toHaveText(new RegExp(`^${projectKey}-\\d+$`), { timeout: 10000 });
      const taskNumber = Number((await tag.innerText()).split('-').pop());

      const pageBen = await ctxBen.newPage();
      await pageBen.goto(`/app/board/${projectKey}`);
      await expect(pageBen.locator('article.card').filter({ hasText: title })).toHaveCount(1);

      // Both still watching the To do column, not Done, before the "commit" lands.
      await expect(pageAnna.locator('section[data-c="2"] article.card').filter({ hasText: title })).toHaveCount(0);
      await expect(pageBen.locator('section[data-c="2"] article.card').filter({ hasText: title })).toHaveCount(0);

      const commitSha = `e2e${Date.now().toString(16)}`;
      const commitMessage = `fixes ${projectKey}-${taskNumber}, ready to ship`;
      await fetch(`${STANDIN_URL}/__control__/merge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          installationTokens: { [installationId]: `ghs_e2e-${installationId}` },
          commitsByRepo: {
            [repositoryFullName]: [
              {
                sha: commitSha,
                message: commitMessage,
                authorName: 'E2E Committer',
                authorEmail: 'e2e-committer@example.com',
                authorLogin: null,
                authorGithubId: null,
                url: `https://example.com/${repositoryFullName}/commit/${commitSha}`,
                date: new Date().toISOString(),
              },
            ],
          },
        }),
      });

      const pushPayload = {
        ref: 'refs/heads/main',
        forced: false,
        repository: { id: repositoryId, default_branch: 'main' },
        commits: [{ id: commitSha, message: commitMessage }],
      };
      const body = JSON.stringify(pushPayload);
      const webhookRes = await fetch(`${BACKEND_URL}/api/github/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Hub-Signature-256': sign(body),
          'X-GitHub-Event': 'push',
          'X-GitHub-Delivery': `e2e-h1-${Date.now()}`,
        },
        body,
      });
      // Answers right away, before the commit is even re-fetched - the
      // work itself happens afterward (BUILD.md Phase 4 review point
      // 3); the UI assertions below already poll with their own
      // timeout, which is what actually waits for it to finish.
      expect(webhookRes.status).toBe(202);

      // Live, on both screens, without either page reloading - the same
      // task-moved socket event a human-driven drag already produces.
      await expect(pageAnna.locator('section[data-c="2"] article.card').filter({ hasText: title })).toHaveCount(1, { timeout: 10000 });
      await expect(pageBen.locator('section[data-c="2"] article.card').filter({ hasText: title })).toHaveCount(1, { timeout: 10000 });
    } finally {
      await ctxAnna.close();
      await ctxBen.close();
    }
  });
});
