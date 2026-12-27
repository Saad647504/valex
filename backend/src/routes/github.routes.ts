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
import { recordCommitsAndFinishTasks, type FinishedTaskEvent } from '@/lib/github/linkCommits';
import { createOAuthState, consumeOAuthState, consumeOAuthStateForCallback, peekOAuthStateOwner } from '@/lib/github/oauthState';
import { parseTaskReferences } from '@/lib/github/taskRefs';
import { verifyWebhookSignature } from '@/lib/github/signature';
import { AppError, asyncRoute, BadRequestError, ConflictError } from '@/lib/errors';
import { prisma } from '@/lib/prisma';
import type { RawBodyRequest } from '@/lib/rawBody';
import { getProjectRole, roleAtLeast } from '@/lib/projectAccess';
import { createTrackedRouter } from '@/lib/routeRegistry';
import { taskLabel } from '@/lib/taskLabel';
import { strictObject } from '@/lib/validation';
import { asAuthed, requireAuth } from '@/middleware/auth';
import { requireProjectRole } from '@/middleware/projectRole';
import { validateBody } from '@/middleware/validate';
import { emitToProject } from '@/realtime/socket';

const SERVICE_UNAVAILABLE = () => new AppError(503, 'GitHub is not available right now.');

const startSchema = strictObject({});
const callbackSchema = z.union([
  strictObject({ code: z.string().trim().min(1).max(500), state: z.string().trim().min(1).max(200) }),
  strictObject({ error: z.string().trim().min(1).max(200), state: z.string().trim().min(1).max(200).optional() }),
]);
const finishSchema = strictObject({ pickToken: z.string().trim().min(1).max(200), repositoryId: z.number().int().positive() });

interface ConnectOption {
  installationId: number;
  repositoryId: number;
  repositoryFullName: string;
  installSettingsUrl: string;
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

/**
 * The single, fixed address GitHub is told to send the browser back to,
 * for both a project connect and a personal account link (BUILD.md
 * Phase 4 review point 1) - built from this server's own configured
 * origin, never from anything a client sends, so it's always exactly
 * what the GitHub App was registered with. GitHub rejects any mismatch
 * outright; it does not support a wildcard here.
 */
function callbackRedirectUri(github: GithubEnv): string {
  return `${github.frontendOrigin}/app/github`;
}

function installationSettingsUrl(github: GithubEnv, installationId: number): string {
  return `${github.oauthBaseUrl}/settings/installations/${installationId}`;
}

// Throttles the catch-up poll (BUILD.md Phase 4 point 5: "at most once
// a minute") - in memory only, so a restart just means the next board
// open polls again immediately, which is harmless and arguably correct
// right after a free-tier server wakes from sleep.
const lastPollAttempt = new Map<string, number>();
const POLL_THROTTLE_MS = 60 * 1000;
// How far back a catch-up poll looks past its own checkpoint - GitHub's
// commits `since` filters by when a commit was *made*, not when it was
// *pushed* (review point 2), so a commit made before the last check but
// pushed only afterward, while this server happened to be asleep, would
// otherwise never be found. "Finish at most once, ever" already makes
// re-seeing the same commit harmless, so looking back further costs
// nothing but a slightly larger page of commits.
const LOOKBACK_MS = 7 * 24 * 60 * 60 * 1000;

/** `task-moved` for every task a commit just finished - emitted only after the transaction that recorded it has actually committed (review point 4). */
function emitFinishedTasks(io: SocketIOServer | undefined, projectId: string, projectKey: string, events: FinishedTaskEvent[]): void {
  for (const event of events) {
    const labeledTask = { ...event.task, key: taskLabel({ key: projectKey }, event.task) };
    emitToProject(io, projectId, 'task-moved', { task: labeledTask, fromColumn: event.fromColumn, toColumn: event.toColumn });
  }
}

/** `github-connection-updated`, so the recent-commits list in the dialog updates live for everyone watching (review point 4) - only called when something was actually recorded. */
async function broadcastConnectionStatus(io: SocketIOServer | undefined, projectId: string): Promise<void> {
  const status = await serializeConnectionStatus(projectId);
  emitToProject(io, projectId, 'github-connection-updated', { projectId, ...status });
}

/** A GithubApiError that means access is genuinely gone, not GitHub itself throttling us (review point 5). */
function isAccessLostError(err: unknown): err is GithubApiError {
  return err instanceof GithubApiError && !err.rateLimited && [401, 403, 404].includes(err.status);
}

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

    const checkpoint = connection.lastCheckedAt ?? connection.connectedAt;
    const lookback = new Date(checkpoint.getTime() - LOOKBACK_MS);
    const since = (lookback < connection.connectedAt ? connection.connectedAt : lookback).toISOString();
    const commits = await listCommitsSince(github, token, owner, name, { sha: repo.defaultBranch, since });

    const project = await prisma.project.findUnique({ where: { id: projectId }, select: { key: true } });
    if (project) {
      const result = await prisma.$transaction((tx) =>
        recordCommitsAndFinishTasks(tx, { projectId, projectKey: project.key, reachedDefaultBranch: true, commits })
      );
      emitFinishedTasks(io, projectId, project.key, result.finishedTasks);
      if (result.recordedAnything) await broadcastConnectionStatus(io, projectId);
    }

    // Only moved forward once this check actually succeeded end to end
    // (review point 2) - a failed attempt (a network blip, a rate
    // limit) must never quietly skip over commits it never actually saw.
    await prisma.githubConnection.update({ where: { projectId }, data: { repositoryFullName: repo.fullName, lastCheckedAt: new Date(), accessLost: false } });
  } catch (err) {
    if (isAccessLostError(err)) {
      await prisma.githubConnection.update({ where: { projectId }, data: { accessLost: true } });
    }
    // Anything else (a network blip, a transient 5xx, GitHub's own rate
    // limiting) is left for the next poll a minute from now.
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

/**
 * Lists every repository the person's own GitHub sign-in can actually
 * see through any installation of this App, paginating installations
 * too (review point 5) - the shared second half of both the OAuth
 * callback and the "I installed it, continue" retry.
 */
async function listConnectOptions(github: GithubEnv, accessToken: string): Promise<{ installationCount: number; firstInstallationId: number | null; options: ConnectOption[] }> {
  const installations = await listUserInstallations(github, accessToken);
  const options: ConnectOption[] = [];
  for (const installation of installations) {
    const repos = await listInstallationRepositoriesForUser(github, accessToken, installation.id);
    for (const repo of repos) {
      options.push({
        installationId: installation.id,
        repositoryId: repo.id,
        repositoryFullName: repo.fullName,
        installSettingsUrl: installationSettingsUrl(github, installation.id),
      });
    }
  }
  return { installationCount: installations.length, firstInstallationId: installations[0]?.id ?? null, options };
}

type ProjectConnectOutcome =
  | { status: 'needs-install'; installUrl: string }
  | { status: 'no-repositories'; installSettingsUrl?: string }
  | { status: 'pick'; pickToken: string; options: ConnectOption[] }
  | { status: 'error'; message: string };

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
        res.status(202).json({ pong: true });
        return;
      }

      // GitHub never redelivers a failed delivery on its own (review
      // point 3, correcting the earlier assumption that it retries past
      // 10 seconds) - so the response is sent before the work starts,
      // not after, and the work itself happens in the background. If it
      // throws, the delivery id is removed again, so a manual
      // redelivery (or the same event sent again) is treated as new
      // rather than mistaken for a duplicate of something that never
      // actually finished. The catch-up poll is the real safety net
      // either way.
      res.status(202).json({ accepted: true });

      void (async () => {
        try {
          if (event === 'push') await handlePush(github, io, payload);
          else if (event === 'pull_request') await handlePullRequest(github, io, payload);
        } catch (err) {
          await prisma.githubWebhookDelivery.deleteMany({ where: { id: deliveryId } });
          // Never the raw error object - it can carry a token or a
          // commit's own content (point 10). Just enough to find it.
          console.error(`[github webhook] delivery ${deliveryId} (${event ?? 'unknown event'}) failed and was removed: ${err instanceof Error ? err.message : 'unknown error'}`);
        } finally {
          webhookProcessedHookForTests?.();
        }
      })();
    })
  );

  router.use(requireAuth(env));

  router.post(
    '/account/link/start',
    validateBody(startSchema),
    asyncRoute(async (req, res) => {
      const github = githubEnvOrThrow(env);
      const userId = asAuthed(req).user.id;
      const state = await prisma.$transaction((tx) => createOAuthState(tx, userId, null));
      res.json({ authorizeUrl: authorizeUrl(github, state) });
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
      const state = await prisma.$transaction((tx) => createOAuthState(tx, userId, projectId));
      res.json({ authorizeUrl: authorizeUrl(github, state) });
    })
  );

  // The one fixed landing spot for both flows above (review point 1) -
  // GitHub only ever sends `state` back, so this is the only place that
  // learns, from the state itself, which of the two it belongs to.
  router.post(
    '/callback',
    validateBody(callbackSchema),
    asyncRoute(async (req, res) => {
      const github = githubEnvOrThrow(env);
      const userId = asAuthed(req).user.id;
      const body = req.body as z.infer<typeof callbackSchema>;

      if ('error' in body) {
        // Cancelled on GitHub (or GitHub itself refused something) -
        // never consumed, so simply trying again just works. Enough is
        // looked up to say where "back" means; nothing else about this
        // attempt is revealed.
        const projectKey = body.state ? await projectKeyForState(userId, body.state) : null;
        res.json({ kind: 'cancelled', projectKey });
        return;
      }

      const consumed = await prisma.$transaction((tx) => consumeOAuthStateForCallback(tx, body.state, userId));
      if (!consumed) {
        throw new BadRequestError('This GitHub sign-in link has expired or was already used.');
      }

      const { accessToken } = await exchangeOAuthCode(github, body.code, callbackRedirectUri(github)).catch(() => {
        throw new BadRequestError('GitHub could not confirm that sign-in.');
      });

      if (consumed.projectId === null) {
        const result = await linkAccount(userId, accessToken);
        res.json({ kind: 'account', result });
        return;
      }

      const project = await prisma.project.findUnique({ where: { id: consumed.projectId }, select: { key: true } });
      if (!project) {
        res.json({ kind: 'account', result: { status: 'error', message: 'That project no longer exists.' } });
        return;
      }

      // Re-checked now, not just when the connect was started - a role
      // can change in the minutes someone spends on GitHub's own pages
      // (review point 1).
      const role = await getProjectRole(userId, consumed.projectId);
      if (!role || !roleAtLeast(role, 'ADMIN')) {
        res.json({ kind: 'project', projectKey: project.key, result: { status: 'error', message: "You're no longer able to manage this project's GitHub connection." } });
        return;
      }

      const result = await startProjectConnect(github, consumed.projectId, userId, accessToken);
      res.json({ kind: 'project', projectKey: project.key, result });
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

  /** account-link logic, factored out so the unified /callback route reads cleanly. */
  async function linkAccount(userId: string, accessToken: string): Promise<{ status: 'linked'; githubLogin: string } | { status: 'error'; message: string }> {
    const ghUser = await getAuthenticatedGithubUser(env.github, accessToken);
    const existing = await prisma.githubIdentity.findUnique({ where: { githubUserId: ghUser.id } });
    if (existing && existing.userId !== userId) {
      throw new ConflictError('That GitHub account is already linked to a different Valex account.');
    }
    await prisma.githubIdentity.upsert({
      where: { userId },
      update: { githubUserId: ghUser.id, githubLogin: ghUser.login },
      create: { userId, githubUserId: ghUser.id, githubLogin: ghUser.login },
    });
    return { status: 'linked', githubLogin: ghUser.login };
  }

  /** project-connect logic (the half of the old connect/callback after the OAuth exchange), factored out the same way. */
  async function startProjectConnect(github: GithubEnv, projectId: string, userId: string, accessToken: string): Promise<ProjectConnectOutcome> {
    const { installationCount, firstInstallationId, options } = await listConnectOptions(github, accessToken);
    if (installationCount === 0) {
      const newState = await prisma.$transaction((tx) => createOAuthState(tx, userId, projectId));
      return { status: 'needs-install', installUrl: installUrl(github, newState) };
    }
    if (options.length === 0) {
      // Installed, but either no repositories were granted, or an
      // organization still has to approve which repositories this
      // installation may see.
      return { status: 'no-repositories', installSettingsUrl: firstInstallationId ? installationSettingsUrl(github, firstInstallationId) : undefined };
    }
    const pickToken = await prisma.$transaction((tx) => createOAuthState(tx, userId, projectId, options));
    return { status: 'pick', pickToken, options };
  }

  async function projectKeyForState(userId: string, state: string): Promise<string | null> {
    const owner = await prisma.$transaction((tx) => peekOAuthStateOwner(tx, state, userId));
    if (!owner?.projectId) return null;
    const project = await prisma.project.findUnique({ where: { id: owner.projectId }, select: { key: true } });
    return project?.key ?? null;
  }

  return router;
}

function authorizeUrl(github: GithubEnv, state: string): string {
  const params = new URLSearchParams({ client_id: github.clientId!, redirect_uri: callbackRedirectUri(github), state });
  return `${github.oauthBaseUrl}/login/oauth/authorize?${params}`;
}

function installUrl(github: GithubEnv, state: string): string {
  return `${github.oauthBaseUrl}/apps/${github.appSlug}/installations/new?${new URLSearchParams({ state })}`;
}

// Test-only hook: a webhook's actual processing now happens after the
// response is sent (see the handler above), so a test needs some way to
// wait for it rather than for the HTTP response alone.
let webhookProcessedHookForTests: (() => void) | null = null;
export function _setWebhookProcessedHookForTests(hook: (() => void) | null): void {
  webhookProcessedHookForTests = hook;
}

interface WebhookCommitRef {
  id: string;
  /** GitHub's own inline message on the push payload - used only as a cheap pre-filter (review point 3), never trusted for the actual link/finish decision, which always re-fetches authoritatively below. */
  message?: string;
}

interface PushPayload {
  ref?: string;
  forced?: boolean;
  commits?: WebhookCommitRef[];
  repository?: { id: number; default_branch: string };
}

async function handlePush(github: GithubEnv, io: SocketIOServer | undefined, payload: Record<string, unknown>): Promise<void> {
  const body = payload as PushPayload;
  if (!body.repository || !body.commits || body.commits.length === 0) return;

  const connections = await prisma.githubConnection.findMany({ where: { repositoryId: body.repository.id } });
  if (connections.length === 0) return;

  const reachedDefaultBranch = body.ref === `refs/heads/${body.repository.default_branch}`;
  // Collected rather than thrown immediately - one connection's
  // failure must not stop the others named by the same push from
  // being tried. Anything left in here once every connection has been
  // tried is rethrown below, so the delivery as a whole is treated as
  // failed (its id removed - review point 3) rather than silently
  // succeeding with some connections never actually processed.
  const hardFailures: unknown[] = [];

  for (const connection of connections) {
    const project = await prisma.project.findUnique({ where: { id: connection.projectId }, select: { key: true } });
    if (!project) continue;

    // Only the commits that plausibly name one of this project's tasks
    // are worth an API round trip each - a push of 500 commits must not
    // cost 500 calls (review point 3). The webhook's own commit message
    // is only a filter here, never the authority for linking/finishing.
    const candidateIds = body.commits.filter((c) => parseTaskReferences(c.message ?? '', project.key).length > 0).map((c) => c.id);
    if (candidateIds.length === 0) continue;

    try {
      const token = await getInstallationAccessToken(github, connection.installationId);
      const [owner, name] = connection.repositoryFullName.split('/');
      // Re-fetched through the authoritative commit endpoint, not
      // trusted from the webhook's own lightweight commit objects -
      // one shape, one parser, shared with the catch-up poller.
      const commits: GithubCommitRef[] = [];
      for (const id of candidateIds) {
        try {
          commits.push(await getCommit(github, token, owner, name, id));
        } catch (err) {
          // Only a 404 (gone - force-pushed away already) or a 422
          // (malformed/unprocessable ref) means "treat as if it
          // doesn't exist" - anything else (a 5xx, a rate limit, a
          // network error) must not be hidden the same way (review
          // point 2), so it propagates to the outer catch below.
          if (err instanceof GithubApiError && (err.status === 404 || err.status === 422)) continue;
          throw err;
        }
      }
      if (commits.length === 0) continue;

      const result = await prisma.$transaction((tx) =>
        recordCommitsAndFinishTasks(tx, { projectId: connection.projectId, projectKey: project.key, reachedDefaultBranch, commits })
      );
      // lastCheckedAt is never touched here - only a successful catch-up
      // check moves it forward (review point 2).
      await prisma.githubConnection.update({ where: { projectId: connection.projectId }, data: { accessLost: false } });
      emitFinishedTasks(io, connection.projectId, project.key, result.finishedTasks);
      if (result.recordedAnything) await broadcastConnectionStatus(io, connection.projectId);
    } catch (err) {
      if (isAccessLostError(err)) {
        await prisma.githubConnection.update({ where: { projectId: connection.projectId }, data: { accessLost: true } });
      } else {
        hardFailures.push(err);
      }
    }
  }

  if (hardFailures.length > 0) throw hardFailures[0];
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

  const hardFailures: unknown[] = [];

  for (const connection of connections) {
    try {
      const token = await getInstallationAccessToken(github, connection.installationId);
      const [owner, name] = connection.repositoryFullName.split('/');
      // The PR's own commit list, not the merge push's SHA - correct
      // under a squash or rebase merge too (BUILD.md Phase 4 point 4).
      const commits = await listPullRequestCommits(github, token, owner, name, body.pull_request.number);

      const project = await prisma.project.findUnique({ where: { id: connection.projectId }, select: { key: true } });
      if (!project) continue;
      const result = await prisma.$transaction((tx) =>
        recordCommitsAndFinishTasks(tx, { projectId: connection.projectId, projectKey: project.key, reachedDefaultBranch: true, commits })
      );
      await prisma.githubConnection.update({ where: { projectId: connection.projectId }, data: { accessLost: false } });
      emitFinishedTasks(io, connection.projectId, project.key, result.finishedTasks);
      if (result.recordedAnything) await broadcastConnectionStatus(io, connection.projectId);
    } catch (err) {
      if (isAccessLostError(err)) {
        await prisma.githubConnection.update({ where: { projectId: connection.projectId }, data: { accessLost: true } });
      } else {
        hardFailures.push(err);
      }
    }
  }

  if (hardFailures.length > 0) throw hardFailures[0];
}
