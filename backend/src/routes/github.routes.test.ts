import { createHmac, generateKeyPairSync } from 'crypto';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '@/app';
import { loadEnv, type AppEnv } from '@/config/env';
import { hashPassword, signToken } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { clearInstallationTokenCacheForTests } from '@/lib/github/client';
import { nodeHttpFetch } from '@/testSupport/aiStandIn';
import { startGithubStandIn, type GithubStandIn, type RawCommit } from '@/testSupport/githubStandIn';
import { _setWebhookProcessedHookForTests } from './github.routes';

const { privateKey: testPrivateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  publicKeyEncoding: { type: 'pkcs1', format: 'pem' },
});
const WEBHOOK_SECRET = 'vitest-webhook-secret';
const FRONTEND_ORIGIN = 'https://valex.example';
const CALLBACK_URL = `${FRONTEND_ORIGIN}/app/github`;
// GithubWebhookDelivery ids are a one-time, never-expiring "seen before"
// record (BUILD.md point 3), so a literal id reused across separate test
// runs against the same local-dev database would look like a genuine
// redelivery the second time around. Scoping every id to this run makes
// each run's deliveries novel regardless of what an earlier run left behind.
const RUN_ID = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

function sign(body: string): string {
  return `sha256=${createHmac('sha256', WEBHOOK_SECRET).update(Buffer.from(body, 'utf8')).digest('hex')}`;
}

function githubEnv(standIn: GithubStandIn): AppEnv {
  return loadEnv({
    ...process.env,
    GITHUB_APP_ID: '123456',
    GITHUB_APP_PRIVATE_KEY: testPrivateKey,
    GITHUB_APP_CLIENT_ID: 'Iv1.test-client',
    GITHUB_APP_CLIENT_SECRET: 'test-client-secret',
    GITHUB_WEBHOOK_SECRET: WEBHOOK_SECRET,
    GITHUB_APP_SLUG: 'valex-test-app',
    GITHUB_API_BASE_URL: standIn.url,
    GITHUB_OAUTH_BASE_URL: standIn.url,
    FRONTEND_ORIGIN,
  });
}

/** The server never takes redirect_uri from a request body anymore (review point 1) - it always builds this one itself, so every test's stand-in enforces exactly this address, same as a real registered Callback URL would. */
function registerCallbackUrl(standIn: GithubStandIn): void {
  standIn.world.registeredRedirectUri = CALLBACK_URL;
}

/** A webhook's actual work now happens after the response is sent (review point 3) - this waits for that background work to settle before a test looks at the database. */
function waitForWebhookProcessed(): Promise<void> {
  return new Promise((resolve) => _setWebhookProcessedHookForTests(resolve));
}

const testUserIds: string[] = [];

afterAll(async () => {
  await prisma.githubWebhookDelivery.deleteMany({ where: { id: { endsWith: RUN_ID } } });
  await prisma.project.deleteMany({ where: { ownerId: { in: testUserIds } } });
  await prisma.user.deleteMany({ where: { id: { in: testUserIds } } });
  await prisma.$disconnect();
});

async function makeUser(label: string) {
  const user = await prisma.user.create({
    data: {
      email: `vitest-githubroutes-${label}-${Date.now()}-${Math.random()}@example.com`,
      username: `vitest_githubroutes_${label}_${Date.now()}_${Math.floor(Math.random() * 1e6)}`,
      firstName: label,
      lastName: 'Tester',
      password: await hashPassword('irrelevant-password-1'),
    },
  });
  testUserIds.push(user.id);
  return user;
}

async function makeProject(ownerId: string, key: string) {
  return prisma.project.create({
    data: {
      name: `Project ${key}`,
      key,
      ownerId,
      columns: { create: [{ name: 'To Do', position: 1 }, { name: 'Done', position: 2, isDefault: true }] },
    },
    include: { columns: true },
  });
}

async function makeTask(projectId: string, columnId: string, creatorId: string, number: number, title: string) {
  return prisma.task.create({ data: { title, number, status: 'TODO', priority: 'MEDIUM', position: number, projectId, columnId, creatorId } });
}

function rawCommit(overrides: Partial<RawCommit> & { sha: string; message: string }): RawCommit {
  return { authorName: 'Someone', authorEmail: 'someone@example.com', authorLogin: null, authorGithubId: null, date: new Date().toISOString(), url: `https://github.com/x/${overrides.sha}`, ...overrides };
}

let standIn: GithubStandIn;
const originalFetch = globalThis.fetch;

beforeEach(async () => {
  standIn = await startGithubStandIn();
  globalThis.fetch = nodeHttpFetch as unknown as typeof fetch;
  // Several tests reuse installation id "42" against a brand new
  // stand-in server each time - without clearing this, a later test's
  // first call would silently reuse an earlier test's still-valid
  // cached token and never even reach the current stand-in's own
  // (possibly revoked) /access_tokens endpoint.
  clearInstallationTokenCacheForTests();
});

afterEach(async () => {
  globalThis.fetch = originalFetch;
  _setWebhookProcessedHookForTests(null);
  await standIn.close();
});

describe('GET /api/github/config', () => {
  it('reports disabled when no GitHub App is configured', async () => {
    const env = loadEnv();
    const res = await request(createApp(env)).get('/api/github/config');
    expect(res.body).toEqual({ enabled: false });
  });

  it('reports enabled once every GitHub var is set', async () => {
    const res = await request(createApp(githubEnv(standIn))).get('/api/github/config');
    expect(res.body).toEqual({ enabled: true });
  });
});

describe('connecting a repository', () => {
  it('a Viewer or Member cannot start, connect, or disconnect - only Owner/Admin can', async () => {
    const owner = await makeUser('roles-owner');
    const member = await makeUser('roles-member');
    const project = await makeProject(owner.id, 'GR1');
    await prisma.projectMember.create({ data: { userId: member.id, projectId: project.id, role: 'MEMBER' } });
    const app = createApp(githubEnv(standIn));
    const memberToken = signToken({ userId: member.id }, githubEnv(standIn));

    const start = await request(app).post(`/api/github/projects/${project.id}/connect/start`).set('Authorization', `Bearer ${memberToken}`).send({});
    expect(start.status).toBe(403);

    const disconnect = await request(app).post(`/api/github/projects/${project.id}/disconnect`).set('Authorization', `Bearer ${memberToken}`);
    expect(disconnect.status).toBe(403);
  });

  it('end to end: start -> callback picks a repo -> finish connects it -> status shows it connected', async () => {
    registerCallbackUrl(standIn);
    const owner = await makeUser('e2e-owner');
    const project = await makeProject(owner.id, 'GR2');
    const env = githubEnv(standIn);
    const app = createApp(env);
    const token = signToken({ userId: owner.id }, env);

    const start = await request(app).post(`/api/github/projects/${project.id}/connect/start`).set('Authorization', `Bearer ${token}`).send({});
    expect(start.status).toBe(200);
    expect(start.body.authorizeUrl).toContain(`redirect_uri=${encodeURIComponent(CALLBACK_URL)}`);
    const state = new URL(start.body.authorizeUrl).searchParams.get('state')!;

    standIn.world.oauthCodes['code-1'] = 'ghu_owner-token';
    standIn.world.users['ghu_owner-token'] = { id: 7001, login: 'e2e-owner-gh' };
    standIn.world.userInstallations['ghu_owner-token'] = [{ id: 42, accountLogin: 'e2e-org', appId: 1 }];
    standIn.world.userInstallationRepos['ghu_owner-token:42'] = [{ id: 900, fullName: 'e2e-org/valex-demo' }];

    const callback = await request(app).post('/api/github/callback').set('Authorization', `Bearer ${token}`).send({ code: 'code-1', state });
    expect(callback.status).toBe(200);
    expect(callback.body.kind).toBe('project');
    expect(callback.body.projectKey).toBe('GR2');
    expect(callback.body.result.status).toBe('pick');
    expect(callback.body.result.options).toEqual([
      { installationId: 42, repositoryId: 900, repositoryFullName: 'e2e-org/valex-demo', installSettingsUrl: `${standIn.url}/settings/installations/42` },
    ]);

    const finish = await request(app)
      .post(`/api/github/projects/${project.id}/connect/finish`)
      .set('Authorization', `Bearer ${token}`)
      .send({ pickToken: callback.body.result.pickToken, repositoryId: 900 });
    expect(finish.status).toBe(200);
    expect(finish.body).toMatchObject({ connected: true, repositoryFullName: 'e2e-org/valex-demo' });

    const status = await request(app).get(`/api/github/projects/${project.id}/status`).set('Authorization', `Bearer ${token}`);
    expect(status.body).toMatchObject({ connected: true, repositoryFullName: 'e2e-org/valex-demo' });
  });

  it('a used or expired state is refused', async () => {
    registerCallbackUrl(standIn);
    const owner = await makeUser('usedstate-owner');
    await makeProject(owner.id, 'GR3');
    const env = githubEnv(standIn);
    const app = createApp(env);
    const token = signToken({ userId: owner.id }, env);

    const used = await request(app).post('/api/github/callback').set('Authorization', `Bearer ${token}`).send({ code: 'whatever', state: 'never-issued' });
    expect(used.status).toBe(400);
  });

  it("another person's state is refused, even for the same project", async () => {
    registerCallbackUrl(standIn);
    const owner = await makeUser('otherstate-owner');
    const other = await makeUser('otherstate-other');
    const project = await makeProject(owner.id, 'GR4');
    await prisma.projectMember.create({ data: { userId: other.id, projectId: project.id, role: 'ADMIN' } });
    const env = githubEnv(standIn);
    const app = createApp(env);
    const ownerToken = signToken({ userId: owner.id }, env);
    const otherToken = signToken({ userId: other.id }, env);

    const start = await request(app).post(`/api/github/projects/${project.id}/connect/start`).set('Authorization', `Bearer ${ownerToken}`).send({});
    const state = new URL(start.body.authorizeUrl).searchParams.get('state')!;

    const stolen = await request(app).post('/api/github/callback').set('Authorization', `Bearer ${otherToken}`).send({ code: 'whatever', state });
    expect(stolen.status).toBe(400);
  });

  it("the role is re-checked at the callback, not just when connecting started - a role lost in between is refused", async () => {
    registerCallbackUrl(standIn);
    const owner = await makeUser('roledrop-owner');
    const admin = await makeUser('roledrop-admin');
    const project = await makeProject(owner.id, 'GR15');
    await prisma.projectMember.create({ data: { userId: admin.id, projectId: project.id, role: 'ADMIN' } });
    const env = githubEnv(standIn);
    const app = createApp(env);
    const adminToken = signToken({ userId: admin.id }, env);

    const start = await request(app).post(`/api/github/projects/${project.id}/connect/start`).set('Authorization', `Bearer ${adminToken}`).send({});
    const state = new URL(start.body.authorizeUrl).searchParams.get('state')!;

    // Demoted to Member before ever reaching GitHub's own pages.
    await prisma.projectMember.update({ where: { userId_projectId: { userId: admin.id, projectId: project.id } }, data: { role: 'MEMBER' } });

    standIn.world.oauthCodes['code-roledrop'] = 'ghu_roledrop';
    standIn.world.users['ghu_roledrop'] = { id: 7010, login: 'roledrop-gh' };

    const callback = await request(app).post('/api/github/callback').set('Authorization', `Bearer ${adminToken}`).send({ code: 'code-roledrop', state });
    expect(callback.status).toBe(200);
    expect(callback.body).toEqual({ kind: 'project', projectKey: 'GR15', result: { status: 'error', message: "You're no longer able to manage this project's GitHub connection." } });
    expect(await prisma.githubConnection.findUnique({ where: { projectId: project.id } })).toBeNull();
  });

  it('cancelling on GitHub (?error=) is reported without consuming the state - retrying still works', async () => {
    registerCallbackUrl(standIn);
    const owner = await makeUser('cancel-owner');
    const project = await makeProject(owner.id, 'GR16');
    const env = githubEnv(standIn);
    const app = createApp(env);
    const token = signToken({ userId: owner.id }, env);

    const start = await request(app).post(`/api/github/projects/${project.id}/connect/start`).set('Authorization', `Bearer ${token}`).send({});
    const state = new URL(start.body.authorizeUrl).searchParams.get('state')!;

    const cancelled = await request(app).post('/api/github/callback').set('Authorization', `Bearer ${token}`).send({ error: 'access_denied', state });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body).toEqual({ kind: 'cancelled', projectKey: 'GR16' });

    // The state was only peeked at, never consumed - clicking Connect
    // again and actually completing it this time still works.
    standIn.world.oauthCodes['code-retry'] = 'ghu_retry';
    standIn.world.users['ghu_retry'] = { id: 7011, login: 'retry-gh' };
    const retried = await request(app).post('/api/github/callback').set('Authorization', `Bearer ${token}`).send({ code: 'code-retry', state });
    expect(retried.status).toBe(200);
    expect(retried.body.result.status).toBe('needs-install');
  });

  it('says the app needs installing when the person has zero installations', async () => {
    registerCallbackUrl(standIn);
    const owner = await makeUser('needsinstall-owner');
    const project = await makeProject(owner.id, 'GR5');
    const env = githubEnv(standIn);
    const app = createApp(env);
    const token = signToken({ userId: owner.id }, env);

    const start = await request(app).post(`/api/github/projects/${project.id}/connect/start`).set('Authorization', `Bearer ${token}`).send({});
    const state = new URL(start.body.authorizeUrl).searchParams.get('state')!;
    standIn.world.oauthCodes['code-noinstall'] = 'ghu_noinstall';
    standIn.world.users['ghu_noinstall'] = { id: 7002, login: 'noinstall-gh' };

    const callback = await request(app).post('/api/github/callback').set('Authorization', `Bearer ${token}`).send({ code: 'code-noinstall', state });
    expect(callback.body.result.status).toBe('needs-install');
    expect(callback.body.result.installUrl).toContain('/apps/valex-test-app/installations/new');
  });

  it('on no repositories available, points at the installation settings page to grant access', async () => {
    registerCallbackUrl(standIn);
    const owner = await makeUser('norepos-owner');
    const project = await makeProject(owner.id, 'GR17');
    const env = githubEnv(standIn);
    const app = createApp(env);
    const token = signToken({ userId: owner.id }, env);

    const start = await request(app).post(`/api/github/projects/${project.id}/connect/start`).set('Authorization', `Bearer ${token}`).send({});
    const state = new URL(start.body.authorizeUrl).searchParams.get('state')!;
    standIn.world.oauthCodes['code-norepos'] = 'ghu_norepos';
    standIn.world.users['ghu_norepos'] = { id: 7012, login: 'norepos-gh' };
    standIn.world.userInstallations['ghu_norepos'] = [{ id: 55, accountLogin: 'norepos-org', appId: 1 }];
    standIn.world.userInstallationRepos['ghu_norepos:55'] = [];

    const callback = await request(app).post('/api/github/callback').set('Authorization', `Bearer ${token}`).send({ code: 'code-norepos', state });
    expect(callback.body.result).toEqual({ status: 'no-repositories', installSettingsUrl: `${standIn.url}/settings/installations/55` });
  });

  it('a forged repositoryId - never one shown by the verified callback - is refused by finish', async () => {
    registerCallbackUrl(standIn);
    const owner = await makeUser('forged-owner');
    const project = await makeProject(owner.id, 'GR6');
    const env = githubEnv(standIn);
    const app = createApp(env);
    const token = signToken({ userId: owner.id }, env);

    const start = await request(app).post(`/api/github/projects/${project.id}/connect/start`).set('Authorization', `Bearer ${token}`).send({});
    const state = new URL(start.body.authorizeUrl).searchParams.get('state')!;
    standIn.world.oauthCodes['code-forged'] = 'ghu_forged';
    standIn.world.users['ghu_forged'] = { id: 7003, login: 'forged-gh' };
    standIn.world.userInstallations['ghu_forged'] = [{ id: 42, accountLogin: 'forged-org', appId: 1 }];
    standIn.world.userInstallationRepos['ghu_forged:42'] = [{ id: 900, fullName: 'forged-org/real-repo' }];

    const callback = await request(app).post('/api/github/callback').set('Authorization', `Bearer ${token}`).send({ code: 'code-forged', state });

    const finish = await request(app)
      .post(`/api/github/projects/${project.id}/connect/finish`)
      .set('Authorization', `Bearer ${token}`)
      .send({ pickToken: callback.body.result.pickToken, repositoryId: 999999 });
    expect(finish.status).toBe(400);
    expect(await prisma.githubConnection.findUnique({ where: { projectId: project.id } })).toBeNull();
  });
});

describe('the one fixed callback address', () => {
  it('the stand-in refuses a redirect_uri that is not exactly the registered one, at the token exchange step', async () => {
    standIn.world.registeredRedirectUri = CALLBACK_URL;
    const owner = await makeUser('wrongredirect-owner');
    const project = await makeProject(owner.id, 'GR18');
    const env = githubEnv(standIn);
    const app = createApp(env);
    const token = signToken({ userId: owner.id }, env);

    const start = await request(app).post(`/api/github/projects/${project.id}/connect/start`).set('Authorization', `Bearer ${token}`).send({});
    const state = new URL(start.body.authorizeUrl).searchParams.get('state')!;
    standIn.world.oauthCodes['code-wrong'] = 'ghu_wrong';
    standIn.world.users['ghu_wrong'] = { id: 7020, login: 'wrong-gh' };

    // Someone else's FRONTEND_ORIGIN would make the server build a
    // different redirect_uri than the one registered - simulated here
    // directly by un-registering the one the server actually sent, so
    // the stand-in's token exchange refuses it exactly like real GitHub
    // would refuse a mismatched callback (review point 1).
    standIn.world.registeredRedirectUri = 'https://someone-else.example/app/github';
    const callback = await request(app).post('/api/github/callback').set('Authorization', `Bearer ${token}`).send({ code: 'code-wrong', state });
    expect(callback.status).toBe(400);
  });
});

describe('the webhook', () => {
  async function connect(ownerId: string, projectId: string, installationId: number, repositoryId: number, repositoryFullName: string) {
    await prisma.githubConnection.create({ data: { projectId, installationId: String(installationId), repositoryId, repositoryFullName, connectedById: ownerId } });
    standIn.world.installationTokens[String(installationId)] = `ghs_token-for-${installationId}`;
  }

  function pushPayload(repositoryId: number, ref: string, defaultBranch: string, shas: string[], forced = false, messages: Record<string, string> = {}) {
    return { ref, forced, repository: { id: repositoryId, default_branch: defaultBranch }, commits: shas.map((id) => ({ id, message: messages[id] })) };
  }

  it('rejects a missing or wrong signature', async () => {
    const app = createApp(githubEnv(standIn));
    const body = JSON.stringify(pushPayload(1, 'refs/heads/main', 'main', []));
    const noSig = await request(app).post('/api/github/webhook').set('Content-Type', 'application/json').set('X-GitHub-Event', 'push').set('X-GitHub-Delivery', `d-1-${RUN_ID}`).send(body);
    expect(noSig.status).toBe(401);
    const wrongSig = await request(app).post('/api/github/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', 'sha256=' + '0'.repeat(64)).set('X-GitHub-Event', 'push').set('X-GitHub-Delivery', `d-2-${RUN_ID}`).send(body);
    expect(wrongSig.status).toBe(401);
  });

  it('answers 202 right away and does the work afterward; a repeated delivery id counts once', async () => {
    const owner = await makeUser('dup-owner');
    const project = await makeProject(owner.id, 'GR7');
    const todo = project.columns.find((c) => c.name === 'To Do')!;
    const task = await makeTask(project.id, todo.id, owner.id, 1, 'Dup task');
    await connect(owner.id, project.id, 42, 900, 'dup-org/dup-repo');
    standIn.world.repos['dup-org/dup-repo'] = { defaultBranch: 'main' };
    standIn.world.commitsByRepo['dup-org/dup-repo'] = [rawCommit({ sha: 'sha-dup-1', message: 'fixes GR7-1' })];

    const app = createApp(githubEnv(standIn));
    const body = JSON.stringify(pushPayload(900, 'refs/heads/main', 'main', ['sha-dup-1'], false, { 'sha-dup-1': 'fixes GR7-1' }));
    const send = () => request(app).post('/api/github/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sign(body)).set('X-GitHub-Event', 'push').set('X-GitHub-Delivery', `d-same-${RUN_ID}`).send(body);

    const done = waitForWebhookProcessed();
    const first = await send();
    expect(first.status).toBe(202);
    await done;

    const second = await send();
    expect(second.status).toBe(200);
    expect(second.body.duplicate).toBe(true);

    const activities = await prisma.activity.findMany({ where: { taskId: task.id, type: 'TASK_FINISHED_BY_COMMIT' } });
    expect(activities).toHaveLength(1);
  });

  it('finishes a task on the default branch, links without finishing on another branch', async () => {
    const owner = await makeUser('branch-owner');
    const project = await makeProject(owner.id, 'GR8');
    const todo = project.columns.find((c) => c.name === 'To Do')!;
    const finishTask = await makeTask(project.id, todo.id, owner.id, 1, 'Finish via push');
    const linkOnlyTask = await makeTask(project.id, todo.id, owner.id, 2, 'Link only');
    await connect(owner.id, project.id, 42, 900, 'branch-org/branch-repo');
    standIn.world.repos['branch-org/branch-repo'] = { defaultBranch: 'main' };
    standIn.world.commitsByRepo['branch-org/branch-repo'] = [
      rawCommit({ sha: 'sha-main-1', message: 'fixes GR8-1' }),
      rawCommit({ sha: 'sha-feature-1', message: 'fixes GR8-2' }),
    ];

    const app = createApp(githubEnv(standIn));

    const mainBody = JSON.stringify(pushPayload(900, 'refs/heads/main', 'main', ['sha-main-1'], false, { 'sha-main-1': 'fixes GR8-1' }));
    let done = waitForWebhookProcessed();
    await request(app).post('/api/github/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sign(mainBody)).set('X-GitHub-Event', 'push').set('X-GitHub-Delivery', `d-main-${RUN_ID}`).send(mainBody);
    await done;

    const featureBody = JSON.stringify(pushPayload(900, 'refs/heads/feature-x', 'main', ['sha-feature-1'], false, { 'sha-feature-1': 'fixes GR8-2' }));
    done = waitForWebhookProcessed();
    await request(app).post('/api/github/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sign(featureBody)).set('X-GitHub-Event', 'push').set('X-GitHub-Delivery', `d-feature-${RUN_ID}`).send(featureBody);
    await done;

    expect((await prisma.task.findUniqueOrThrow({ where: { id: finishTask.id } })).status).toBe('DONE');
    expect((await prisma.task.findUniqueOrThrow({ where: { id: linkOnlyTask.id } })).status).toBe('TODO');
  });

  it("a commit naming another project's key never touches that project", async () => {
    const owner = await makeUser('wrongkey-owner');
    const projectA = await makeProject(owner.id, 'GRA');
    const projectB = await makeProject(owner.id, 'GRB');
    const todoA = projectA.columns.find((c) => c.name === 'To Do')!;
    const todoB = projectB.columns.find((c) => c.name === 'To Do')!;
    const taskA = await makeTask(projectA.id, todoA.id, owner.id, 1, 'A task');
    await makeTask(projectB.id, todoB.id, owner.id, 1, 'B task');
    await connect(owner.id, projectA.id, 42, 900, 'wrongkey-org/repo');
    standIn.world.repos['wrongkey-org/repo'] = { defaultBranch: 'main' };
    standIn.world.commitsByRepo['wrongkey-org/repo'] = [rawCommit({ sha: 'sha-wrongkey-1', message: 'fixes GRB-1' })];

    const app = createApp(githubEnv(standIn));
    const body = JSON.stringify(pushPayload(900, 'refs/heads/main', 'main', ['sha-wrongkey-1'], false, { 'sha-wrongkey-1': 'fixes GRB-1' }));
    const done = waitForWebhookProcessed();
    await request(app).post('/api/github/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sign(body)).set('X-GitHub-Event', 'push').set('X-GitHub-Delivery', `d-wrongkey-${RUN_ID}`).send(body);
    await done;

    expect((await prisma.task.findUniqueOrThrow({ where: { id: taskA.id } })).status).toBe('TODO');
  });

  it('two projects connected to the same repository are each matched only against their own key', async () => {
    const ownerA = await makeUser('samerepo-a');
    const ownerB = await makeUser('samerepo-b');
    const projectA = await makeProject(ownerA.id, 'SRA');
    const projectB = await makeProject(ownerB.id, 'SRB');
    const todoA = projectA.columns.find((c) => c.name === 'To Do')!;
    const todoB = projectB.columns.find((c) => c.name === 'To Do')!;
    const taskA = await makeTask(projectA.id, todoA.id, ownerA.id, 1, 'A task');
    const taskB = await makeTask(projectB.id, todoB.id, ownerB.id, 1, 'B task');
    await connect(ownerA.id, projectA.id, 42, 900, 'shared-org/shared-repo');
    await connect(ownerB.id, projectB.id, 43, 900, 'shared-org/shared-repo');
    standIn.world.installationTokens['42'] = 'ghs_token-42';
    standIn.world.installationTokens['43'] = 'ghs_token-43';
    standIn.world.repos['shared-org/shared-repo'] = { defaultBranch: 'main' };
    standIn.world.commitsByRepo['shared-org/shared-repo'] = [rawCommit({ sha: 'sha-shared-1', message: 'fixes SRA-1 and fixes SRB-1' })];

    const app = createApp(githubEnv(standIn));
    const body = JSON.stringify(pushPayload(900, 'refs/heads/main', 'main', ['sha-shared-1'], false, { 'sha-shared-1': 'fixes SRA-1 and fixes SRB-1' }));
    const done = waitForWebhookProcessed();
    await request(app).post('/api/github/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sign(body)).set('X-GitHub-Event', 'push').set('X-GitHub-Delivery', `d-shared-${RUN_ID}`).send(body);
    await done;

    expect((await prisma.task.findUniqueOrThrow({ where: { id: taskA.id } })).status).toBe('DONE');
    expect((await prisma.task.findUniqueOrThrow({ where: { id: taskB.id } })).status).toBe('DONE');
  });

  it('a merged pull request finishes its tasks, by the authoritative commit list, not the merge push itself', async () => {
    const owner = await makeUser('merged-owner');
    const project = await makeProject(owner.id, 'GR9');
    const todo = project.columns.find((c) => c.name === 'To Do')!;
    const task = await makeTask(project.id, todo.id, owner.id, 1, 'Merged via PR');
    await connect(owner.id, project.id, 42, 900, 'merged-org/merged-repo');
    standIn.world.pullCommits['merged-org/merged-repo/5'] = [rawCommit({ sha: 'original-sha', message: 'fixes GR9-1' })];

    const app = createApp(githubEnv(standIn));
    const body = JSON.stringify({ action: 'closed', pull_request: { number: 5, merged: true }, repository: { id: 900 } });
    const done = waitForWebhookProcessed();
    await request(app).post('/api/github/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sign(body)).set('X-GitHub-Event', 'pull_request').set('X-GitHub-Delivery', `d-merged-${RUN_ID}`).send(body);
    await done;

    expect((await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).status).toBe('DONE');
  });

  it('a pull request closed without merging never finishes anything', async () => {
    const owner = await makeUser('closed-owner');
    const project = await makeProject(owner.id, 'GR10');
    const todo = project.columns.find((c) => c.name === 'To Do')!;
    const task = await makeTask(project.id, todo.id, owner.id, 1, 'Closed not merged');
    await connect(owner.id, project.id, 42, 900, 'closed-org/closed-repo');
    standIn.world.pullCommits['closed-org/closed-repo/6'] = [rawCommit({ sha: 'closed-sha', message: 'fixes GR10-1' })];

    const app = createApp(githubEnv(standIn));
    const body = JSON.stringify({ action: 'closed', pull_request: { number: 6, merged: false }, repository: { id: 900 } });
    const res = await request(app).post('/api/github/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sign(body)).set('X-GitHub-Event', 'pull_request').set('X-GitHub-Delivery', `d-closed-${RUN_ID}`).send(body);
    expect(res.status).toBe(202);

    expect((await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).status).toBe('TODO');
  });

  it('marks the connection access-lost when the installation has been revoked, without failing the delivery', async () => {
    const owner = await makeUser('revoked-owner');
    const project = await makeProject(owner.id, 'GR11');
    await connect(owner.id, project.id, 42, 900, 'revoked-org/revoked-repo');
    standIn.world.revokedInstallations.add('42');

    const app = createApp(githubEnv(standIn));
    const body = JSON.stringify(pushPayload(900, 'refs/heads/main', 'main', ['sha-revoked-1'], false, { 'sha-revoked-1': 'fixes GR11-1' }));
    const done = waitForWebhookProcessed();
    const res = await request(app).post('/api/github/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sign(body)).set('X-GitHub-Event', 'push').set('X-GitHub-Delivery', `d-revoked-${RUN_ID}`).send(body);
    expect(res.status).toBe(202);
    await done;

    expect((await prisma.githubConnection.findUniqueOrThrow({ where: { projectId: project.id } })).accessLost).toBe(true);
  });

  it('a GitHub rate limit never marks the connection access-lost', async () => {
    const owner = await makeUser('ratelimit-owner');
    const project = await makeProject(owner.id, 'GR19');
    await connect(owner.id, project.id, 42, 900, 'ratelimit-org/ratelimit-repo');
    standIn.world.repos['ratelimit-org/ratelimit-repo'] = { defaultBranch: 'main' };
    standIn.world.forceNextResponse = { status: 403, headers: { 'X-RateLimit-Remaining': '0' }, body: { message: 'rate limited' } };

    const app = createApp(githubEnv(standIn));
    const body = JSON.stringify(pushPayload(900, 'refs/heads/main', 'main', ['sha-ratelimit-1'], false, { 'sha-ratelimit-1': 'fixes GR19-1' }));
    const done = waitForWebhookProcessed();
    await request(app).post('/api/github/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sign(body)).set('X-GitHub-Event', 'push').set('X-GitHub-Delivery', `d-ratelimit-${RUN_ID}`).send(body);
    await done;

    expect((await prisma.githubConnection.findUniqueOrThrow({ where: { projectId: project.id } })).accessLost).toBe(false);
  });

  it('a delivery whose work throws removes its own delivery id, so a manual redelivery is treated as new', async () => {
    const owner = await makeUser('throws-owner');
    const project = await makeProject(owner.id, 'GR20');
    await connect(owner.id, project.id, 42, 900, 'throws-org/throws-repo');
    // No repo registered at all - the catch-up/installation-token step
    // succeeds, but fetching the commit after that 500s instead of 404s,
    // simulating a transient failure that isn't "the commit is gone".
    standIn.world.forceNextResponse = { status: 500, body: { message: 'stand-in simulated failure' } };

    const app = createApp(githubEnv(standIn));
    const deliveryId = `d-throws-${RUN_ID}`;
    const body = JSON.stringify(pushPayload(900, 'refs/heads/main', 'main', ['sha-throws-1'], false, { 'sha-throws-1': 'fixes GR20-1' }));
    const done = waitForWebhookProcessed();
    const res = await request(app).post('/api/github/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sign(body)).set('X-GitHub-Event', 'push').set('X-GitHub-Delivery', deliveryId).send(body);
    expect(res.status).toBe(202);
    await done;

    // Removed, not left behind as "already seen" - a real redelivery of
    // this exact id must be accepted as new, not swallowed as a dup.
    expect(await prisma.githubWebhookDelivery.findUnique({ where: { id: deliveryId } })).toBeNull();
  });

  it('a force push rewriting history never un-finishes or re-finishes an already-done task', async () => {
    const owner = await makeUser('forcepush-owner');
    const project = await makeProject(owner.id, 'GR14');
    const todo = project.columns.find((c) => c.name === 'To Do')!;
    const task = await makeTask(project.id, todo.id, owner.id, 1, 'Rebased into history');
    await connect(owner.id, project.id, 42, 900, 'forcepush-org/forcepush-repo');
    standIn.world.commitsByRepo['forcepush-org/forcepush-repo'] = [rawCommit({ sha: 'sha-original', message: 'fixes GR14-1' })];

    const app = createApp(githubEnv(standIn));
    const originalBody = JSON.stringify(pushPayload(900, 'refs/heads/main', 'main', ['sha-original'], false, { 'sha-original': 'fixes GR14-1' }));
    let done = waitForWebhookProcessed();
    await request(app).post('/api/github/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sign(originalBody)).set('X-GitHub-Event', 'push').set('X-GitHub-Delivery', `d-fp-original-${RUN_ID}`).send(originalBody);
    await done;
    expect((await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).status).toBe('DONE');

    // The branch is rebased: "sha-original" is gone (force-pushed away,
    // the API can no longer find it), replaced by a brand new commit
    // that names the very same, already-finished task.
    standIn.world.commitsByRepo['forcepush-org/forcepush-repo'] = [rawCommit({ sha: 'sha-rebased', message: 'fixes GR14-1' })];
    const forcedBody = JSON.stringify(pushPayload(900, 'refs/heads/main', 'main', ['sha-original', 'sha-rebased'], true, { 'sha-original': 'fixes GR14-1', 'sha-rebased': 'fixes GR14-1' }));
    done = waitForWebhookProcessed();
    const res = await request(app).post('/api/github/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sign(forcedBody)).set('X-GitHub-Event', 'push').set('X-GitHub-Delivery', `d-fp-forced-${RUN_ID}`).send(forcedBody);
    expect(res.status).toBe(202);
    await done;

    expect((await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).status).toBe('DONE');
    expect(await prisma.activity.findMany({ where: { taskId: task.id, type: 'TASK_FINISHED_BY_COMMIT' } })).toHaveLength(1);
  });

  it("never re-fetches a commit whose own webhook message names no task of this project", async () => {
    const owner = await makeUser('nomention-owner');
    const project = await makeProject(owner.id, 'GR21');
    await connect(owner.id, project.id, 42, 900, 'nomention-org/nomention-repo');
    standIn.world.repos['nomention-org/nomention-repo'] = { defaultBranch: 'main' };
    // No commit is registered at all - if the handler re-fetched it
    // anyway, the stand-in would 404 and the delivery would still
    // succeed either way, so what actually proves the pre-filter
    // worked is that no request for it was ever made at all.
    standIn.world.installationTokens['42'] = 'ghs_token-nomention';

    const app = createApp(githubEnv(standIn));
    const body = JSON.stringify(pushPayload(900, 'refs/heads/main', 'main', ['sha-nomention-1'], false, { 'sha-nomention-1': 'just tidying up, no task here' }));
    const done = waitForWebhookProcessed();
    const res = await request(app).post('/api/github/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sign(body)).set('X-GitHub-Event', 'push').set('X-GitHub-Delivery', `d-nomention-${RUN_ID}`).send(body);
    expect(res.status).toBe(202);
    await done;

    expect(standIn.world.requests.some((r) => r.path.includes('/commits/sha-nomention-1'))).toBe(false);
  });
});

describe('catch-up polling (status endpoint)', () => {
  it('finds a missed push the next time the board opens', async () => {
    const owner = await makeUser('catchup-owner');
    const project = await makeProject(owner.id, 'GR12');
    const todo = project.columns.find((c) => c.name === 'To Do')!;
    const task = await makeTask(project.id, todo.id, owner.id, 1, 'Missed while asleep');
    await prisma.githubConnection.create({ data: { projectId: project.id, installationId: '42', repositoryId: 900, repositoryFullName: 'catchup-org/catchup-repo', connectedById: owner.id, lastCheckedAt: new Date(Date.now() - 60 * 60 * 1000) } });
    standIn.world.installationTokens['42'] = 'ghs_token-catchup';
    standIn.world.reposById[900] = { fullName: 'catchup-org/catchup-repo', defaultBranch: 'main' };
    standIn.world.commitsByRepo['catchup-org/catchup-repo'] = [rawCommit({ sha: 'sha-catchup-1', message: 'fixes GR12-1', date: new Date().toISOString() })];

    const env = githubEnv(standIn);
    const app = createApp(env);
    const token = signToken({ userId: owner.id }, env);
    const status = await request(app).get(`/api/github/projects/${project.id}/status`).set('Authorization', `Bearer ${token}`);

    expect(status.body.connected).toBe(true);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).status).toBe('DONE');
  });

  it('looks back 7 days before lastCheckedAt - a commit made before the last check but pushed only while the server slept is still found', async () => {
    const owner = await makeUser('lookback-owner');
    const project = await makeProject(owner.id, 'GR22');
    const todo = project.columns.find((c) => c.name === 'To Do')!;
    const task = await makeTask(project.id, todo.id, owner.id, 1, 'Made before the last check, pushed after it');
    const connectedAt = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const lastCheckedAt = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    // The task itself has to predate the commit, or the new "an old
    // commit must never finish a task created after it" guard (review
    // point 2) would exclude it for an entirely different, legitimate
    // reason than the one this test is after.
    await prisma.task.update({ where: { id: task.id }, data: { createdAt: connectedAt } });
    await prisma.githubConnection.create({ data: { projectId: project.id, installationId: '42', repositoryId: 900, repositoryFullName: 'lookback-org/lookback-repo', connectedById: owner.id, connectedAt, lastCheckedAt } });
    standIn.world.installationTokens['42'] = 'ghs_token-lookback';
    standIn.world.reposById[900] = { fullName: 'lookback-org/lookback-repo', defaultBranch: 'main' };
    // Committed 5 days before the last check - outside a naive
    // `since=lastCheckedAt`, but inside the required 7-day lookback.
    const madeAt = new Date(lastCheckedAt.getTime() - 5 * 24 * 60 * 60 * 1000);
    standIn.world.commitsByRepo['lookback-org/lookback-repo'] = [rawCommit({ sha: 'sha-lookback-1', message: 'fixes GR22-1', date: madeAt.toISOString() })];

    const env = githubEnv(standIn);
    const app = createApp(env);
    const token = signToken({ userId: owner.id }, env);
    await request(app).get(`/api/github/projects/${project.id}/status`).set('Authorization', `Bearer ${token}`);

    expect((await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).status).toBe('DONE');
  });

  it('never looks back further than connectedAt', async () => {
    const owner = await makeUser('floor-owner');
    const project = await makeProject(owner.id, 'GR23');
    const connectedAt = new Date(Date.now() - 24 * 60 * 60 * 1000);
    await prisma.githubConnection.create({ data: { projectId: project.id, installationId: '42', repositoryId: 900, repositoryFullName: 'floor-org/floor-repo', connectedById: owner.id, connectedAt, lastCheckedAt: connectedAt } });
    standIn.world.installationTokens['42'] = 'ghs_token-floor';
    standIn.world.reposById[900] = { fullName: 'floor-org/floor-repo', defaultBranch: 'main' };

    const env = githubEnv(standIn);
    const app = createApp(env);
    const token = signToken({ userId: owner.id }, env);
    await request(app).get(`/api/github/projects/${project.id}/status`).set('Authorization', `Bearer ${token}`);

    const commitsRequest = standIn.world.requests.find((r) => r.path === '/repos/floor-org/floor-repo/commits');
    expect(commitsRequest).toBeDefined();
    const since = new URLSearchParams(commitsRequest!.query).get('since');
    expect(new Date(since!).getTime()).toBeGreaterThanOrEqual(connectedAt.getTime());
  });

  it('a failed catch-up check never moves lastCheckedAt forward', async () => {
    const owner = await makeUser('failedcatchup-owner');
    const project = await makeProject(owner.id, 'GR24');
    const lastCheckedAt = new Date(Date.now() - 60 * 60 * 1000);
    await prisma.githubConnection.create({ data: { projectId: project.id, installationId: '99', repositoryId: 900, repositoryFullName: 'x/y', connectedById: owner.id, lastCheckedAt } });
    standIn.world.revokedInstallations.add('99');

    const env = githubEnv(standIn);
    const app = createApp(env);
    const token = signToken({ userId: owner.id }, env);
    await request(app).get(`/api/github/projects/${project.id}/status`).set('Authorization', `Bearer ${token}`);

    const connection = await prisma.githubConnection.findUniqueOrThrow({ where: { projectId: project.id } });
    expect(connection.lastCheckedAt?.getTime()).toBe(lastCheckedAt.getTime());
    expect(connection.accessLost).toBe(true);
  });

  it('a GitHub rate limit while polling never marks the connection access-lost', async () => {
    const owner = await makeUser('ratelimitpoll-owner');
    const project = await makeProject(owner.id, 'GR25');
    await prisma.githubConnection.create({ data: { projectId: project.id, installationId: '42', repositoryId: 900, repositoryFullName: 'x/y', connectedById: owner.id } });
    standIn.world.installationTokens['42'] = 'ghs_token-ratelimitpoll';
    standIn.world.forceNextResponse = { status: 429, body: { message: 'rate limited' } };

    const env = githubEnv(standIn);
    const app = createApp(env);
    const token = signToken({ userId: owner.id }, env);
    await request(app).get(`/api/github/projects/${project.id}/status`).set('Authorization', `Bearer ${token}`);

    expect((await prisma.githubConnection.findUniqueOrThrow({ where: { projectId: project.id } })).accessLost).toBe(false);
  });

  it('detects access removed while polling, not just on a webhook', async () => {
    const owner = await makeUser('catchup-revoked-owner');
    const project = await makeProject(owner.id, 'GR13');
    await prisma.githubConnection.create({ data: { projectId: project.id, installationId: '99', repositoryId: 900, repositoryFullName: 'x/y', connectedById: owner.id } });
    standIn.world.revokedInstallations.add('99');

    const env = githubEnv(standIn);
    const app = createApp(env);
    const token = signToken({ userId: owner.id }, env);
    await request(app).get(`/api/github/projects/${project.id}/status`).set('Authorization', `Bearer ${token}`);

    expect((await prisma.githubConnection.findUniqueOrThrow({ where: { projectId: project.id } })).accessLost).toBe(true);
  });
});

describe('linking a personal GitHub account', () => {
  it('links the signed-in person to their own GitHub account', async () => {
    registerCallbackUrl(standIn);
    const user = await makeUser('link-self');
    const env = githubEnv(standIn);
    const app = createApp(env);
    const token = signToken({ userId: user.id }, env);

    const start = await request(app).post('/api/github/account/link/start').set('Authorization', `Bearer ${token}`).send({});
    const state = new URL(start.body.authorizeUrl).searchParams.get('state')!;
    standIn.world.oauthCodes['code-link'] = 'ghu_link-self';
    standIn.world.users['ghu_link-self'] = { id: 8001, login: 'link-self-gh' };

    const callback = await request(app).post('/api/github/callback').set('Authorization', `Bearer ${token}`).send({ code: 'code-link', state });
    expect(callback.status).toBe(200);
    expect(callback.body).toEqual({ kind: 'account', result: { status: 'linked', githubLogin: 'link-self-gh' } });

    const identity = await prisma.githubIdentity.findUniqueOrThrow({ where: { userId: user.id } });
    expect(identity.githubUserId).toBe(8001);

    const status = await request(app).get('/api/github/account/link').set('Authorization', `Bearer ${token}`);
    expect(status.body).toEqual({ linked: true, githubLogin: 'link-self-gh' });

    await request(app).delete('/api/github/account/link').set('Authorization', `Bearer ${token}`);
    const afterUnlink = await request(app).get('/api/github/account/link').set('Authorization', `Bearer ${token}`);
    expect(afterUnlink.body).toEqual({ linked: false });
  });

  it('refuses to link a GitHub account already linked to someone else', async () => {
    registerCallbackUrl(standIn);
    const first = await makeUser('link-first');
    const second = await makeUser('link-second');
    await prisma.githubIdentity.create({ data: { userId: first.id, githubUserId: 8002, githubLogin: 'shared-gh' } });

    const env = githubEnv(standIn);
    const app = createApp(env);
    const token = signToken({ userId: second.id }, env);
    const start = await request(app).post('/api/github/account/link/start').set('Authorization', `Bearer ${token}`).send({});
    const state = new URL(start.body.authorizeUrl).searchParams.get('state')!;
    standIn.world.oauthCodes['code-conflict'] = 'ghu_conflict';
    standIn.world.users['ghu_conflict'] = { id: 8002, login: 'shared-gh' };

    const callback = await request(app).post('/api/github/callback').set('Authorization', `Bearer ${token}`).send({ code: 'code-conflict', state });
    expect(callback.status).toBe(409);
  });
});
