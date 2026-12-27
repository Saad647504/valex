import { Router } from 'express';
import type { Server as SocketIOServer } from 'socket.io';
import { z } from 'zod';
import type { AppEnv, GithubEnv } from '@/config/env';
import {
  exchangeOAuthCode,
  getAuthenticatedGithubUser,
  getCommit,
  getInstallationAccessToken,
  getRepoById,
  GithubApiError,
  listCommitsSince,
  listInstallationRepositoriesForUser,
  listPullRequestCommits,
  listUserInstallations,
  type GithubCommitRef,
} from '@/lib/github/client';
import { recordCommitsAndFinishTasks } from '@/lib/github/linkCommits';
import { createOAuthState, consumeOAuthState } from '@/lib/github/oauthState';
import { verifyWebhookSignature } from '@/lib/github/signature';
import { AppError, asyncRoute, BadRequestError, ConflictError } from '@/lib/errors';
import { prisma } from '@/lib/prisma';
import type { RawBodyRequest } from '@/lib/rawBody';
import { createTrackedRouter } from '@/lib/routeRegistry';
import { strictObject } from '@/lib/validation';
import { asAuthed, requireAuth } from '@/middleware/auth';
import { requireProjectRole } from '@/middleware/projectRole';
import { validateBody } from '@/middleware/validate';
import { emitToProject } from '@/realtime/socket';

const SERVICE_UNAVAILABLE = () => new AppError(503, 'GitHub is not available right now.');

const redirectUriSchema = z.string().trim().url().max(2000);

const startSchema = strictObject({ redirectUri: redirectUriSchema });
const callbackSchema = strictObject({ code: z.string().trim().min(1).max(500), state: z.string().trim().min(1).max(200), redirectUri: redirectUriSchema });
const finishSchema = strictObject({ pickToken: z.string().trim().min(1).max(200), repositoryId: z.number().int().positive() });

interface ConnectOption {
  installationId: number;
  repositoryId: number;
  repositoryFullName: string;
}

function isConnectOptionArray(value: unknown): value is ConnectOption[] {
  return (
    Array.isArray(value) &&
    value.every(
      (o) =>
        o &&
        typeof o === 'object' &&
        typeof (o as ConnectOption).installationId === 'number' &&
        typeof (o as ConnectOption).repositoryId === 'number' &&
        typeof (o as ConnectOption).repositoryFullName === 'string'
    )
  );
}

function githubEnvOrThrow(env: AppEnv): GithubEnv {
  if (!env.github.enabled) throw SERVICE_UNAVAILABLE();
  return env.github;
}

// Throttles the catch-up poll (BUILD.md Phase 4 point 5: "at most once
// a minute") - in memory only, so a restart just means the next board
// open polls again immediately, which is harmless and arguably correct
// right after a free-tier server wakes from sleep.
const lastPollAttempt = new Map<string, number>();
const POLL_THROTTLE_MS = 60 * 1000;

async function maybePollCatchUp(github: GithubEnv, io: SocketIOServer | undefined, projectId: string): Promise<void> {
  const last = lastPollAttempt.get(projectId) ?? 0;
  if (Date.now() - last < POLL_THROTTLE_MS) return;
  lastPollAttempt.set(projectId, Date.now());

  const connection = await prisma.githubConnection.findUnique({ where: { projectId } });
  if (!connection || connection.repositoryId === null) return;

  try {
    const token = await getInstallationAccessToken(github, connection.installationId);
    const repo = await getRepoById(github, token, connection.repositoryId);
    const [owner, name] = repo.fullName.split('/');
    const since = (connection.lastCheckedAt ?? connection.connectedAt).toISOString();
    const commits = await listCommitsSince(github, token, owner, name, { sha: repo.defaultBranch, since });

    const project = await prisma.project.findUnique({ where: { id: projectId }, select: { key: true } });
    if (project) {
      await prisma.$transaction((tx) => recordCommitsAndFinishTasks(tx, io, { projectId, projectKey: project.key, reachedDefaultBranch: true, commits }));
    }

    await prisma.githubConnection.update({ where: { projectId }, data: { repositoryFullName: repo.fullName, lastCheckedAt: new Date(), accessLost: false } });
  } catch (err) {
    if (err instanceof GithubApiError && [401, 403, 404].includes(err.status)) {
      await prisma.githubConnection.update({ where: { projectId }, data: { accessLost: true } });
    }
    // Anything else (a network blip, a transient 5xx) is left for the
    // next poll a minute from now - a status check must never fail just
    // because GitHub itself is briefly unreachable.
  }
}

async function serializeConnectionStatus(projectId: string) {
  const connection = await prisma.githubConnection.findUnique({ where: { projectId } });
  if (!connection) return { connected: false as const };

  const recentLinks = await prisma.githubCommitTask.findMany({
    where: { task: { projectId } },
    orderBy: { createdAt: 'desc' },
    take: 10,
    include: { commit: true, task: { select: { number: true, title: true } } },
  });

  return {
    connected: true as const,
    repositoryFullName: connection.repositoryFullName,
    accessLost: connection.accessLost,
    lastCheckedAt: connection.lastCheckedAt,
    connectedAt: connection.connectedAt,
    recentCommits: recentLinks.map((l) => ({
      sha: l.commit.sha,
      message: l.commit.message,
      authorName: l.commit.authorName,
      url: l.commit.url,
      committedAt: l.commit.committedAt,
      taskNumber: l.task.number,
      taskTitle: l.task.title,
      finishedTask: l.finishedTask,
    })),
  };
}

export function githubRoutes(env: AppEnv, io?: SocketIOServer): Router {
  const router = createTrackedRouter('/api/github');

  router.get(
    '/config',
    asyncRoute(async (_req, res) => {
      res.json({ enabled: env.github.enabled });
    })
  );

  // GitHub calls this directly - never a signed-in Valex session, so it
  // must never go through requireAuth, and must read the exact raw
  // bytes express.json() parsed req.body from (app.ts's `verify`
  // callback) before trusting anything in that body at all.
  router.post(
    '/webhook',
    asyncRoute(async (req, res) => {
      const github = env.github;
      const rawBody = (req as RawBodyRequest).rawBody;
      const signature = req.header('x-hub-signature-256');
      if (!github.enabled || !rawBody || !verifyWebhookSignature(rawBody, signature, github.webhookSecret!)) {
        res.status(401).json({ error: 'Invalid signature.' });
        return;
      }

      const deliveryId = req.header('x-github-delivery');
      if (!deliveryId) {
        res.status(400).json({ error: 'Missing X-GitHub-Delivery.' });
        return;
      }
      try {
        await prisma.githubWebhookDelivery.create({ data: { id: deliveryId } });
      } catch {
        // Unique constraint hit - this exact delivery was already
        // accepted once (a GitHub retry, or a genuine redelivery).
        // Counts once, per BUILD.md Phase 4 point 3.
        res.status(200).json({ duplicate: true });
        return;
      }

      const event = req.header('x-github-event');
      const payload = req.body as Record<string, unknown>;

      if (event === 'ping') {
        res.status(200).json({ pong: true });
        return;
      }

      if (event === 'push') {
        await handlePush(github, io, payload);
      } else if (event === 'pull_request') {
        await handlePullRequest(github, io, payload);
      }

      res.status(200).json({ ok: true });
    })
  );

  router.use(requireAuth(env));

  router.post(
    '/account/link/start',
    validateBody(startSchema),
    asyncRoute(async (req, res) => {
      const github = githubEnvOrThrow(env);
      const userId = asAuthed(req).user.id;
      const { redirectUri } = req.body as z.infer<typeof startSchema>;
      const state = await prisma.$transaction((tx) => createOAuthState(tx, userId, null));
      res.json({ authorizeUrl: authorizeUrl(github, redirectUri, state) });
    })
  );

  router.post(
    '/account/link/callback',
    validateBody(callbackSchema),
    asyncRoute(async (req, res) => {
      const github = githubEnvOrThrow(env);
      const userId = asAuthed(req).user.id;
      const body = req.body as z.infer<typeof callbackSchema>;

      const consumed = await prisma.$transaction((tx) => consumeOAuthState(tx, body.state, userId, null));
      if (!consumed) throw new BadRequestError('This GitHub sign-in link has expired or was already used.');

      const { accessToken } = await exchangeOAuthCode(github, body.code, body.redirectUri).catch(() => {
        throw new BadRequestError('GitHub could not confirm that sign-in.');
      });
      const ghUser = await getAuthenticatedGithubUser(github, accessToken);

      const existing = await prisma.githubIdentity.findUnique({ where: { githubUserId: ghUser.id } });
      if (existing && existing.userId !== userId) {
        throw new ConflictError('That GitHub account is already linked to a different Valex account.');
      }

      await prisma.githubIdentity.upsert({
        where: { userId },
        update: { githubUserId: ghUser.id, githubLogin: ghUser.login },
        create: { userId, githubUserId: ghUser.id, githubLogin: ghUser.login },
      });
      res.json({ githubLogin: ghUser.login });
    })
  );

  router.get(
    '/account/link',
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const identity = await prisma.githubIdentity.findUnique({ where: { userId } });
      res.json(identity ? { linked: true, githubLogin: identity.githubLogin } : { linked: false });
    })
  );

  router.delete(
    '/account/link',
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      await prisma.githubIdentity.deleteMany({ where: { userId } });
      res.json({ message: 'GitHub account unlinked.' });
    })
  );

  router.post(
    '/projects/:projectId/connect/start',
    requireProjectRole('ADMIN'),
    validateBody(startSchema),
    asyncRoute(async (req, res) => {
      const github = githubEnvOrThrow(env);
      const userId = asAuthed(req).user.id;
      const projectId = req.params.projectId;
      const { redirectUri } = req.body as z.infer<typeof startSchema>;
      const state = await prisma.$transaction((tx) => createOAuthState(tx, userId, projectId));
      res.json({ authorizeUrl: authorizeUrl(github, redirectUri, state) });
    })
  );

  router.post(
    '/projects/:projectId/connect/callback',
    requireProjectRole('ADMIN'),
    validateBody(callbackSchema),
    asyncRoute(async (req, res) => {
      const github = githubEnvOrThrow(env);
      const userId = asAuthed(req).user.id;
      const projectId = req.params.projectId;
      const body = req.body as z.infer<typeof callbackSchema>;

      const consumed = await prisma.$transaction((tx) => consumeOAuthState(tx, body.state, userId, projectId));
      if (!consumed) throw new BadRequestError('This GitHub sign-in link has expired or was already used.');

      const { accessToken } = await exchangeOAuthCode(github, body.code, body.redirectUri).catch(() => {
        throw new BadRequestError('GitHub could not confirm that sign-in.');
      });

      const installations = await listUserInstallations(github, accessToken);
      if (installations.length === 0) {
        const newState = await prisma.$transaction((tx) => createOAuthState(tx, userId, projectId));
        res.json({ status: 'needs-install', installUrl: installUrl(github, newState) });
        return;
      }

      const options: ConnectOption[] = [];
      for (const installation of installations) {
        const repos = await listInstallationRepositoriesForUser(github, accessToken, installation.id);
        for (const repo of repos) options.push({ installationId: installation.id, repositoryId: repo.id, repositoryFullName: repo.fullName });
      }

      if (options.length === 0) {
        // Installed, but either no repositories were granted, or an
        // organization still has to approve which repositories this
        // installation may see.
        res.json({ status: 'no-repositories' });
        return;
      }

      const pickToken = await prisma.$transaction((tx) => createOAuthState(tx, userId, projectId, options));
      res.json({ status: 'pick', pickToken, options });
    })
  );

  router.post(
    '/projects/:projectId/connect/finish',
    requireProjectRole('ADMIN'),
    validateBody(finishSchema),
    asyncRoute(async (req, res) => {
      githubEnvOrThrow(env);
      const userId = asAuthed(req).user.id;
      const projectId = req.params.projectId;
      const body = req.body as z.infer<typeof finishSchema>;

      const consumed = await prisma.$transaction((tx) => consumeOAuthState(tx, body.pickToken, userId, projectId));
      if (!consumed || !isConnectOptionArray(consumed.options)) {
        throw new BadRequestError('This repository picker has expired or was already used.');
      }
      // Never trusts repositoryId from the request directly - only one
      // already present in the options this person's own GitHub
      // sign-in verified moments earlier (BUILD.md Phase 4 point 5).
      const chosen = consumed.options.find((o) => o.repositoryId === body.repositoryId);
      if (!chosen) throw new BadRequestError("That repository wasn't one you were shown.");

      await prisma.githubConnection.upsert({
        where: { projectId },
        update: {
          installationId: String(chosen.installationId),
          repositoryId: chosen.repositoryId,
          repositoryFullName: chosen.repositoryFullName,
          connectedById: userId,
          accessLost: false,
          lastCheckedAt: null,
        },
        create: {
          projectId,
          installationId: String(chosen.installationId),
          repositoryId: chosen.repositoryId,
          repositoryFullName: chosen.repositoryFullName,
          connectedById: userId,
        },
      });

      const status = await serializeConnectionStatus(projectId);
      emitToProject(io, projectId, 'github-connection-updated', { projectId, ...status });
      res.json(status);
    })
  );

  router.post(
    '/projects/:projectId/disconnect',
    requireProjectRole('ADMIN'),
    asyncRoute(async (req, res) => {
      const projectId = req.params.projectId;
      await prisma.githubConnection.deleteMany({ where: { projectId } });
      emitToProject(io, projectId, 'github-connection-updated', { projectId, connected: false });
      res.json({ connected: false });
    })
  );

  router.get(
    '/projects/:projectId/status',
    requireProjectRole('VIEWER'),
    asyncRoute(async (req, res) => {
      const projectId = req.params.projectId;
      if (env.github.enabled) await maybePollCatchUp(env.github, io, projectId);
      res.json(await serializeConnectionStatus(projectId));
    })
  );

  return router;
}

function authorizeUrl(github: GithubEnv, redirectUri: string, state: string): string {
  const params = new URLSearchParams({ client_id: github.clientId!, redirect_uri: redirectUri, state });
  return `${github.oauthBaseUrl}/login/oauth/authorize?${params}`;
}

function installUrl(github: GithubEnv, state: string): string {
  return `${github.oauthBaseUrl}/apps/${github.appSlug}/installations/new?${new URLSearchParams({ state })}`;
}

interface PushPayload {
  ref?: string;
  forced?: boolean;
  commits?: Array<{ id: string }>;
  repository?: { id: number; default_branch: string };
}

async function handlePush(github: GithubEnv, io: SocketIOServer | undefined, payload: Record<string, unknown>): Promise<void> {
  const body = payload as PushPayload;
  if (!body.repository || !body.commits || body.commits.length === 0) return;

  const connections = await prisma.githubConnection.findMany({ where: { repositoryId: body.repository.id } });
  if (connections.length === 0) return;

  const reachedDefaultBranch = body.ref === `refs/heads/${body.repository.default_branch}`;

  for (const connection of connections) {
    try {
      const token = await getInstallationAccessToken(github, connection.installationId);
      const [owner, name] = connection.repositoryFullName.split('/');
      // Re-fetched through the authoritative commit endpoint, not
      // trusted from the webhook's own lightweight commit objects -
      // one shape, one parser, shared with the catch-up poller.
      const commits: GithubCommitRef[] = [];
      for (const c of body.commits) {
        try {
          commits.push(await getCommit(github, token, owner, name, c.id));
        } catch {
          // A commit the webhook mentioned but the API can no longer
          // find (force-pushed away already) - skip it, not fatal.
        }
      }

      const project = await prisma.project.findUnique({ where: { id: connection.projectId }, select: { key: true } });
      if (!project) continue;
      await prisma.$transaction((tx) => recordCommitsAndFinishTasks(tx, io, { projectId: connection.projectId, projectKey: project.key, reachedDefaultBranch, commits }));
      await prisma.githubConnection.update({ where: { projectId: connection.projectId }, data: { accessLost: false, lastCheckedAt: new Date() } });
    } catch (err) {
      if (err instanceof GithubApiError && [401, 403, 404].includes(err.status)) {
        await prisma.githubConnection.update({ where: { projectId: connection.projectId }, data: { accessLost: true } });
      }
    }
  }
}

interface PullRequestPayload {
  action?: string;
  pull_request?: { number: number; merged?: boolean };
  repository?: { id: number };
}

async function handlePullRequest(github: GithubEnv, io: SocketIOServer | undefined, payload: Record<string, unknown>): Promise<void> {
  const body = payload as PullRequestPayload;
  if (body.action !== 'closed' || !body.pull_request?.merged || !body.repository) return;

  const connections = await prisma.githubConnection.findMany({ where: { repositoryId: body.repository.id } });
  if (connections.length === 0) return;

  for (const connection of connections) {
    try {
      const token = await getInstallationAccessToken(github, connection.installationId);
      const [owner, name] = connection.repositoryFullName.split('/');
      // The PR's own commit list, not the merge push's SHA - correct
      // under a squash or rebase merge too (BUILD.md Phase 4 point 4).
      const commits = await listPullRequestCommits(github, token, owner, name, body.pull_request.number);

      const project = await prisma.project.findUnique({ where: { id: connection.projectId }, select: { key: true } });
      if (!project) continue;
      await prisma.$transaction((tx) => recordCommitsAndFinishTasks(tx, io, { projectId: connection.projectId, projectKey: project.key, reachedDefaultBranch: true, commits }));
      await prisma.githubConnection.update({ where: { projectId: connection.projectId }, data: { accessLost: false, lastCheckedAt: new Date() } });
    } catch (err) {
      if (err instanceof GithubApiError && [401, 403, 404].includes(err.status)) {
        await prisma.githubConnection.update({ where: { projectId: connection.projectId }, data: { accessLost: true } });
      }
    }
  }
}
