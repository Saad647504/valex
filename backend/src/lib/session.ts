import type { AppEnv } from '@/config/env';
import { verifyToken, type JwtPayload } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export interface AuthUser {
  id: string;
  email: string;
  username: string;
  role: string;
}

/** Thrown for every way a token can fail to represent a live session - callers map it to whatever their transport needs (HTTP 401, a socket rejection, ...). */
export class SessionInvalidError extends Error {}

/**
 * The one check REST requests and socket connections both use to decide
 * whether a bearer token still represents a live session: verifies the
 * JWT, loads the user it names, and rejects a deleted/deactivated
 * account or a token issued before that account's last password change.
 * Having this in one place (instead of once per transport) is what makes
 * "disconnect this person's sockets when their password changes" and
 * "the REST API does the same thing" the same guarantee instead of two
 * that can drift apart.
 */
export async function authenticateToken(
  token: string,
  env: Pick<AppEnv, 'jwtSecret'>
): Promise<{ user: AuthUser; payload: JwtPayload }> {
  let payload: JwtPayload;
  try {
    payload = verifyToken(token, env);
  } catch {
    throw new SessionInvalidError('Invalid or expired session.');
  }

  const user = await prisma.user.findUnique({ where: { id: payload.userId } });
  if (!user || !user.isActive) {
    throw new SessionInvalidError('Invalid or expired session.');
  }

  // jwt.sign() floors iat to whole seconds, so comparing it against a
  // millisecond-precision passwordChangedAt would flag a token as stale
  // whenever the two happen within the same second (e.g. register and
  // its first /me call) even though nothing changed after it was issued.
  // Floor passwordChangedAt the same way before comparing.
  const issuedAt = typeof payload.iat === 'number' ? payload.iat : 0;
  const changedAt = Math.floor(user.passwordChangedAt.getTime() / 1000);
  if (changedAt > issuedAt) {
    throw new SessionInvalidError('Your password changed - log in again.');
  }

  return {
    user: { id: user.id, email: user.email, username: user.username, role: user.role },
    payload,
  };
}
