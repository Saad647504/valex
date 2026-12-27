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
 */
export async function consumeOAuthState(tx: Prisma.TransactionClient, token: string, userId: string, projectId: string | null): Promise<ConsumedOAuthState | null> {
  const row = await tx.githubOAuthState.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!row) return null;
  if (row.consumedAt) return null;
  if (row.expiresAt.getTime() < Date.now()) return null;
  if (row.userId !== userId) return null;
  if (row.projectId !== projectId) return null;

  await tx.githubOAuthState.update({ where: { id: row.id }, data: { consumedAt: new Date() } });
  return { options: row.options };
}
