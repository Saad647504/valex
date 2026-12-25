import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AppEnv } from '@/config/env';
import { verifyToken } from '@/lib/auth';
import { UnauthorizedError } from '@/lib/errors';
import { prisma } from '@/lib/prisma';

export interface AuthUser {
  id: string;
  email: string;
  username: string;
  role: string;
}

export interface AuthedRequest extends Request {
  user: AuthUser;
}

/**
 * Verifies the bearer token and loads the user it names. Rejects if the
 * token is missing, invalid, expired, names a deleted/deactivated user, or
 * was issued before that user's last password change - a password change
 * ends every session issued before it, even though the token itself is a
 * stateless JWT with nothing server-side to revoke.
 */
export function requireAuth(env: Pick<AppEnv, 'jwtSecret'>): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    void (async () => {
      const header = req.headers.authorization;
      const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
      if (!token) {
        next(new UnauthorizedError());
        return;
      }

      let payload;
      try {
        payload = verifyToken(token, env);
      } catch {
        next(new UnauthorizedError('Invalid or expired session.'));
        return;
      }

      const user = await prisma.user.findUnique({ where: { id: payload.userId } });
      if (!user || !user.isActive) {
        next(new UnauthorizedError('Invalid or expired session.'));
        return;
      }

      // jwt.sign() floors iat to whole seconds, so comparing it against a
      // millisecond-precision passwordChangedAt would flag a token as stale
      // whenever the two happen within the same second (e.g. register and
      // its first /me call) even though nothing changed after it was
      // issued. Floor passwordChangedAt the same way before comparing.
      const issuedAt = typeof payload.iat === 'number' ? payload.iat : 0;
      const changedAt = Math.floor(user.passwordChangedAt.getTime() / 1000);
      if (changedAt > issuedAt) {
        next(new UnauthorizedError('Your password changed - log in again.'));
        return;
      }

      (req as AuthedRequest).user = {
        id: user.id,
        email: user.email,
        username: user.username,
        role: user.role,
      };
      next();
    })().catch(next);
  };
}

/** Narrows a request already passed through requireAuth(). */
export function asAuthed(req: Request): AuthedRequest {
  return req as AuthedRequest;
}
