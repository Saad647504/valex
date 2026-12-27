import { createHash, randomBytes } from 'crypto';
import type { Prisma } from '@prisma/client';

const STATE_TTL_MS = 10 * 60 * 1000;

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * A fresh one-time token for a GitHub OAuth round trip - the `state`
 * sent to GitHub itself, or (passing `options`) the second leg's own
 * "pick a repository" token, which carries the installations/
 * repositories a callback already verified with the person's own
 * GitHub sign-in (BUILD.md Phase 4 points 4-5). Only the hash is
 * stored; the plaintext token exists only in this return value and
 * whatever URL/response it's handed back in.
 */
export async function createOAuthState(
  tx: Prisma.TransactionClient,
  userId: string,
  projectId: string | null,
  options: unknown = null
): Promise<string> {
  const token = randomBytes(32).toString('hex');
  await tx.githubOAuthState.create({
    data: { tokenHash: hashToken(token), userId, projectId, options: options as Prisma.InputJsonValue | undefined, expiresAt: new Date(Date.now() + STATE_TTL_MS) },
  });
  return token;
}

export interface ConsumedOAuthState {
  options: unknown;
}

/**
 * Consumes a token - valid only once, within 10 minutes, and only for
 * the exact person and project it was minted for. Anything else
 * (unknown, expired, already used, or a different person/project
 * trying to use someone else's) returns null rather than distinguishing
 * why, so a guess can't be narrowed down by the error it gets back.
 *
 * The claim itself is one conditional UPDATE, not a read then a write -
 * `consumedAt: null` is part of the WHERE clause, not just checked
 * beforehand, so two requests racing on the same token can't both read
 * "not yet consumed" and both go on to use it. Whichever one's UPDATE
 * actually matches a row (count === 1) is the only one that gets it;
 * Postgres's own row lock serializes the other, which then matches
 * nothing once the first has committed.
 */
export async function consumeOAuthState(tx: Prisma.TransactionClient, token: string, userId: string, projectId: string | null): Promise<ConsumedOAuthState | null> {
  const tokenHash = hashToken(token);
  const claim = await tx.githubOAuthState.updateMany({
    where: { tokenHash, userId, projectId, consumedAt: null, expiresAt: { gt: new Date() } },
    data: { consumedAt: new Date() },
  });
  if (claim.count !== 1) return null;

  // Safe to read now without racing anyone - this row is exclusively
  // ours, the moment the conditional update above actually matched it.
  const row = await tx.githubOAuthState.findUnique({ where: { tokenHash } });
  return { options: row?.options ?? null };
}

/**
 * Read-only: tells the GitHub callback page whether a state it's looking
 * at (one GitHub just bounced back with, on success or on `?error=`)
 * belongs to this person and, if so, which project it was for (null for
 * a personal account link) - never consumes it, so a cancelled or merely
 * curious look never burns the one real use a retry would need.
 */
export async function peekOAuthStateOwner(tx: Prisma.TransactionClient, token: string, userId: string): Promise<{ projectId: string | null } | null> {
  const row = await tx.githubOAuthState.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!row || row.userId !== userId) return null;
  return { projectId: row.projectId };
}

export interface ConsumedCallbackState extends ConsumedOAuthState {
  projectId: string | null;
}

/**
 * The one fixed GitHub callback (BUILD.md Phase 4 review point 1) can't
 * know in advance whether the state it's holding was minted for a
 * personal account link (projectId null) or a project connect (projectId
 * set) - this reads that first (the peek above), then consumes with the
 * now-known projectId as the match, atomically, inside the same
 * transaction as the caller's other work. Peeking first never weakens
 * the atomicity the conditional UPDATE already guarantees - two
 * concurrent callers can both peek the same still-unconsumed row, but
 * only one of their consumes can ever match it.
 */
export async function consumeOAuthStateForCallback(tx: Prisma.TransactionClient, token: string, userId: string): Promise<ConsumedCallbackState | null> {
  const owner = await peekOAuthStateOwner(tx, token, userId);
  if (!owner) return null;
  const consumed = await consumeOAuthState(tx, token, userId, owner.projectId);
  if (!consumed) return null;
  return { ...consumed, projectId: owner.projectId };
}
