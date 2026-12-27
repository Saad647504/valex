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

const { privateKey: testPrivateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  publicKeyEncoding: { type: 'pkcs1', format: 'pem' },
});
const WEBHOOK_SECRET = 'vitest-webhook-secret';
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
  });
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

    const start = await request(app)
      .post(`/api/github/projects/${project.id}/connect/start`)
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ redirectUri: 'https://valex.example/callback' });
    expect(start.status).toBe(403);

    const disconnect = await request(app).post(`/api/github/projects/${project.id}/disconnect`).set('Authorization', `Bearer ${memberToken}`);
    expect(disconnect.status).toBe(403);
  });

  it('end to end: start -> callback picks a repo -> finish connects it -> status shows it connected', async () => {
    const owner = await makeUser('e2e-owner');
    const project = await makeProject(owner.id, 'GR2');
    const env = githubEnv(standIn);
    const app = createApp(env);
    const token = signToken({ userId: owner.id }, env);

    const start = await request(app)
      .post(`/api/github/projects/${project.id}/connect/start`)
      .set('Authorization', `Bearer ${token}`)
      .send({ redirectUri: 'https://valex.example/callback' });
    expect(start.status).toBe(200);
    const state = new URL(start.body.authorizeUrl).searchParams.get('state')!;

    standIn.world.oauthCodes['code-1'] = 'ghu_owner-token';
    standIn.world.users['ghu_owner-token'] = { id: 7001, login: 'e2e-owner-gh' };
    standIn.world.userInstallations['ghu_owner-token'] = [{ id: 42, accountLogin: 'e2e-org', appId: 1 }];
    standIn.world.userInstallationRepos['ghu_owner-token:42'] = [{ id: 900, fullName: 'e2e-org/valex-demo' }];

    const callback = await request(app)
      .post(`/api/github/projects/${project.id}/connect/callback`)
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'code-1', state, redirectUri: 'https://valex.example/callback' });
    expect(callback.status).toBe(200);
    expect(callback.body.status).toBe('pick');
    expect(callback.body.options).toEqual([{ installationId: 42, repositoryId: 900, repositoryFullName: 'e2e-org/valex-demo' }]);

    const finish = await request(app)
      .post(`/api/github/projects/${project.id}/connect/finish`)
      .set('Authorization', `Bearer ${token}`)
      .send({ pickToken: callback.body.pickToken, repositoryId: 900 });
    expect(finish.status).toBe(200);
    expect(finish.body).toMatchObject({ connected: true, repositoryFullName: 'e2e-org/valex-demo' });

    const status = await request(app).get(`/api/github/projects/${project.id}/status`).set('Authorization', `Bearer ${token}`);
    expect(status.body).toMatchObject({ connected: true, repositoryFullName: 'e2e-org/valex-demo' });
  });

  it('a used or expired state is refused', async () => {
    const owner = await makeUser('usedstate-owner');
    const project = await makeProject(owner.id, 'GR3');
    const env = githubEnv(standIn);
    const app = createApp(env);
    const token = signToken({ userId: owner.id }, env);

    const used = await request(app)
      .post(`/api/github/projects/${project.id}/connect/callback`)
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'whatever', state: 'never-issued', redirectUri: 'https://valex.example/callback' });
    expect(used.status).toBe(400);
  });

  it("another person's state is refused, even for the same project", async () => {
    const owner = await makeUser('otherstate-owner');
    const other = await makeUser('otherstate-other');
    const project = await makeProject(owner.id, 'GR4');
    await prisma.projectMember.create({ data: { userId: other.id, projectId: project.id, role: 'ADMIN' } });
    const env = githubEnv(standIn);
    const app = createApp(env);
    const ownerToken = signToken({ userId: owner.id }, env);
    const otherToken = signToken({ userId: other.id }, env);

    const start = await request(app)
      .post(`/api/github/projects/${project.id}/connect/start`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ redirectUri: 'https://valex.example/callback' });
    const state = new URL(start.body.authorizeUrl).searchParams.get('state')!;

    const stolen = await request(app)
      .post(`/api/github/projects/${project.id}/connect/callback`)
      .set('Authorization', `Bearer ${otherToken}`)
      .send({ code: 'whatever', state, redirectUri: 'https://valex.example/callback' });
    expect(stolen.status).toBe(400);
  });

  it('says the app needs installing when the person has zero installations', async () => {
    const owner = await makeUser('needsinstall-owner');
    const project = await makeProject(owner.id, 'GR5');
    const env = githubEnv(standIn);
    const app = createApp(env);
    const token = signToken({ userId: owner.id }, env);

    const start = await request(app)
      .post(`/api/github/projects/${project.id}/connect/start`)
      .set('Authorization', `Bearer ${token}`)
      .send({ redirectUri: 'https://valex.example/callback' });
    const state = new URL(start.body.authorizeUrl).searchParams.get('state')!;
    standIn.world.oauthCodes['code-noinstall'] = 'ghu_noinstall';
    standIn.world.users['ghu_noinstall'] = { id: 7002, login: 'noinstall-gh' };

    const callback = await request(app)
      .post(`/api/github/projects/${project.id}/connect/callback`)
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'code-noinstall', state, redirectUri: 'https://valex.example/callback' });
    expect(callback.body.status).toBe('needs-install');
    expect(callback.body.installUrl).toContain('/apps/valex-test-app/installations/new');
  });

  it('a forged repositoryId - never one shown by the verified callback - is refused by finish', async () => {
    const owner = await makeUser('forged-owner');
    const project = await makeProject(owner.id, 'GR6');
    const env = githubEnv(standIn);
    const app = createApp(env);
    const token = signToken({ userId: owner.id }, env);

    const start = await request(app)
      .post(`/api/github/projects/${project.id}/connect/start`)
      .set('Authorization', `Bearer ${token}`)
      .send({ redirectUri: 'https://valex.example/callback' });
    const state = new URL(start.body.authorizeUrl).searchParams.get('state')!;
    standIn.world.oauthCodes['code-forged'] = 'ghu_forged';
    standIn.world.users['ghu_forged'] = { id: 7003, login: 'forged-gh' };
    standIn.world.userInstallations['ghu_forged'] = [{ id: 42, accountLogin: 'forged-org', appId: 1 }];
    standIn.world.userInstallationRepos['ghu_forged:42'] = [{ id: 900, fullName: 'forged-org/real-repo' }];

    const callback = await request(app)
      .post(`/api/github/projects/${project.id}/connect/callback`)
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'code-forged', state, redirectUri: 'https://valex.example/callback' });

    const finish = await request(app)
      .post(`/api/github/projects/${project.id}/connect/finish`)
      .set('Authorization', `Bearer ${token}`)
      .send({ pickToken: callback.body.pickToken, repositoryId: 999999 });
    expect(finish.status).toBe(400);
    expect(await prisma.githubConnection.findUnique({ where: { projectId: project.id } })).toBeNull();
  });
});

describe('the webhook', () => {
  async function connect(ownerId: string, projectId: string, installationId: number, repositoryId: number, repositoryFullName: string) {
    await prisma.githubConnection.create({ data: { projectId, installationId: String(installationId), repositoryId, repositoryFullName, connectedById: ownerId } });
    standIn.world.installationTokens[String(installationId)] = `ghs_token-for-${installationId}`;
  }

  function pushPayload(repositoryId: number, ref: string, defaultBranch: string, shas: string[], forced = false) {
    return { ref, forced, repository: { id: repositoryId, default_branch: defaultBranch }, commits: shas.map((id) => ({ id })) };
  }

  it('rejects a missing or wrong signature', async () => {
    const app = createApp(githubEnv(standIn));
    const body = JSON.stringify(pushPayload(1, 'refs/heads/main', 'main', []));
    const noSig = await request(app).post('/api/github/webhook').set('Content-Type', 'application/json').set('X-GitHub-Event', 'push').set('X-GitHub-Delivery', `d-1-${RUN_ID}`).send(body);
    expect(noSig.status).toBe(401);
    const wrongSig = await request(app).post('/api/github/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', 'sha256=' + '0'.repeat(64)).set('X-GitHub-Event', 'push').set('X-GitHub-Delivery', `d-2-${RUN_ID}`).send(body);
    expect(wrongSig.status).toBe(401);
  });

  it('a repeated delivery id counts once', async () => {
    const owner = await makeUser('dup-owner');
    const project = await makeProject(owner.id, 'GR7');
    const todo = project.columns.find((c) => c.name === 'To Do')!;
    const task = await makeTask(project.id, todo.id, owner.id, 1, 'Dup task');
    await connect(owner.id, project.id, 42, 900, 'dup-org/dup-repo');
    standIn.world.repos['dup-org/dup-repo'] = { defaultBranch: 'main' };
    standIn.world.commitsByRepo['dup-org/dup-repo'] = [rawCommit({ sha: 'sha-dup-1', message: 'fixes GR7-1' })];

    const app = createApp(githubEnv(standIn));
    const body = JSON.stringify(pushPayload(900, 'refs/heads/main', 'main', ['sha-dup-1']));
    const send = () => request(app).post('/api/github/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sign(body)).set('X-GitHub-Event', 'push').set('X-GitHub-Delivery', `d-same-${RUN_ID}`).send(body);

    const first = await send();
    expect(first.status).toBe(200);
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

    const mainBody = JSON.stringify(pushPayload(900, 'refs/heads/main', 'main', ['sha-main-1']));
    await request(app).post('/api/github/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sign(mainBody)).set('X-GitHub-Event', 'push').set('X-GitHub-Delivery', `d-main-${RUN_ID}`).send(mainBody);

    const featureBody = JSON.stringify(pushPayload(900, 'refs/heads/feature-x', 'main', ['sha-feature-1']));
    await request(app).post('/api/github/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sign(featureBody)).set('X-GitHub-Event', 'push').set('X-GitHub-Delivery', `d-feature-${RUN_ID}`).send(featureBody);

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
    const body = JSON.stringify(pushPayload(900, 'refs/heads/main', 'main', ['sha-wrongkey-1']));
    await request(app).post('/api/github/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sign(body)).set('X-GitHub-Event', 'push').set('X-GitHub-Delivery', `d-wrongkey-${RUN_ID}`).send(body);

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
    const body = JSON.stringify(pushPayload(900, 'refs/heads/main', 'main', ['sha-shared-1']));
    await request(app).post('/api/github/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sign(body)).set('X-GitHub-Event', 'push').set('X-GitHub-Delivery', `d-shared-${RUN_ID}`).send(body);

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
    await request(app).post('/api/github/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sign(body)).set('X-GitHub-Event', 'pull_request').set('X-GitHub-Delivery', `d-merged-${RUN_ID}`).send(body);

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
    await request(app).post('/api/github/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sign(body)).set('X-GitHub-Event', 'pull_request').set('X-GitHub-Delivery', `d-closed-${RUN_ID}`).send(body);

    expect((await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).status).toBe('TODO');
  });

  it('marks the connection access-lost when the installation has been revoked, without failing the delivery', async () => {
    const owner = await makeUser('revoked-owner');
    const project = await makeProject(owner.id, 'GR11');
    await connect(owner.id, project.id, 42, 900, 'revoked-org/revoked-repo');
    standIn.world.revokedInstallations.add('42');

    const app = createApp(githubEnv(standIn));
    const body = JSON.stringify(pushPayload(900, 'refs/heads/main', 'main', ['sha-revoked-1']));
    const res = await request(app).post('/api/github/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sign(body)).set('X-GitHub-Event', 'push').set('X-GitHub-Delivery', `d-revoked-${RUN_ID}`).send(body);

    expect(res.status).toBe(200);
    expect((await prisma.githubConnection.findUniqueOrThrow({ where: { projectId: project.id } })).accessLost).toBe(true);
  });

  it('a force push rewriting history never un-finishes or re-finishes an already-done task', async () => {
    const owner = await makeUser('forcepush-owner');
    const project = await makeProject(owner.id, 'GR14');
    const todo = project.columns.find((c) => c.name === 'To Do')!;
    const task = await makeTask(project.id, todo.id, owner.id, 1, 'Rebased into history');
    await connect(owner.id, project.id, 42, 900, 'forcepush-org/forcepush-repo');
    standIn.world.commitsByRepo['forcepush-org/forcepush-repo'] = [rawCommit({ sha: 'sha-original', message: 'fixes GR14-1' })];

    const app = createApp(githubEnv(standIn));
    const originalBody = JSON.stringify(pushPayload(900, 'refs/heads/main', 'main', ['sha-original']));
    await request(app).post('/api/github/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sign(originalBody)).set('X-GitHub-Event', 'push').set('X-GitHub-Delivery', `d-fp-original-${RUN_ID}`).send(originalBody);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).status).toBe('DONE');

    // The branch is rebased: "sha-original" is gone (force-pushed away,
    // the API can no longer find it), replaced by a brand new commit
    // that names the very same, already-finished task.
    standIn.world.commitsByRepo['forcepush-org/forcepush-repo'] = [rawCommit({ sha: 'sha-rebased', message: 'fixes GR14-1' })];
    const forcedBody = JSON.stringify(pushPayload(900, 'refs/heads/main', 'main', ['sha-original', 'sha-rebased'], true));
    const res = await request(app).post('/api/github/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sign(forcedBody)).set('X-GitHub-Event', 'push').set('X-GitHub-Delivery', `d-fp-forced-${RUN_ID}`).send(forcedBody);

    expect(res.status).toBe(200);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).status).toBe('DONE');
    expect(await prisma.activity.findMany({ where: { taskId: task.id, type: 'TASK_FINISHED_BY_COMMIT' } })).toHaveLength(1);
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
    const user = await makeUser('link-self');
    const env = githubEnv(standIn);
    const app = createApp(env);
    const token = signToken({ userId: user.id }, env);

    const start = await request(app).post('/api/github/account/link/start').set('Authorization', `Bearer ${token}`).send({ redirectUri: 'https://valex.example/settings' });
    const state = new URL(start.body.authorizeUrl).searchParams.get('state')!;
    standIn.world.oauthCodes['code-link'] = 'ghu_link-self';
    standIn.world.users['ghu_link-self'] = { id: 8001, login: 'link-self-gh' };

    const callback = await request(app).post('/api/github/account/link/callback').set('Authorization', `Bearer ${token}`).send({ code: 'code-link', state, redirectUri: 'https://valex.example/settings' });
    expect(callback.status).toBe(200);
    expect(callback.body.githubLogin).toBe('link-self-gh');

    const identity = await prisma.githubIdentity.findUniqueOrThrow({ where: { userId: user.id } });
    expect(identity.githubUserId).toBe(8001);

    const status = await request(app).get('/api/github/account/link').set('Authorization', `Bearer ${token}`);
    expect(status.body).toEqual({ linked: true, githubLogin: 'link-self-gh' });

    await request(app).delete('/api/github/account/link').set('Authorization', `Bearer ${token}`);
    const afterUnlink = await request(app).get('/api/github/account/link').set('Authorization', `Bearer ${token}`);
    expect(afterUnlink.body).toEqual({ linked: false });
  });

  it('refuses to link a GitHub account already linked to someone else', async () => {
    const first = await makeUser('link-first');
    const second = await makeUser('link-second');
    await prisma.githubIdentity.create({ data: { userId: first.id, githubUserId: 8002, githubLogin: 'shared-gh' } });

    const env = githubEnv(standIn);
    const app = createApp(env);
    const token = signToken({ userId: second.id }, env);
    const start = await request(app).post('/api/github/account/link/start').set('Authorization', `Bearer ${token}`).send({ redirectUri: 'https://valex.example/settings' });
    const state = new URL(start.body.authorizeUrl).searchParams.get('state')!;
    standIn.world.oauthCodes['code-conflict'] = 'ghu_conflict';
    standIn.world.users['ghu_conflict'] = { id: 8002, login: 'shared-gh' };

    const callback = await request(app).post('/api/github/account/link/callback').set('Authorization', `Bearer ${token}`).send({ code: 'code-conflict', state, redirectUri: 'https://valex.example/settings' });
    expect(callback.status).toBe(409);
  });
});
