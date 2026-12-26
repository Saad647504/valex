import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AppEnv } from '@/config/env';
import { UnauthorizedError } from '@/lib/errors';
import { authenticateToken, SessionInvalidError, type AuthUser } from '@/lib/session';

export type { AuthUser };

export interface AuthedRequest extends Request {
  user: AuthUser;
}

/**
 * Verifies the bearer token via the same check sockets use (lib/session.ts)
 * - missing/invalid/expired, a deleted/deactivated user, or a token issued
 * before that user's last password change are all rejected the same way
 * on both transports.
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

      try {
        const { user } = await authenticateToken(token, env);
        (req as AuthedRequest).user = user;
        next();
      } catch (err) {
        if (err instanceof SessionInvalidError) {
          next(new UnauthorizedError(err.message));
          return;
        }
        next(err);
      }
    })().catch(next);
  };
}

/** Narrows a request already passed through requireAuth(). */
export function asAuthed(req: Request): AuthedRequest {
  return req as AuthedRequest;
}
