import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { ForbiddenError, NotFoundError } from '@/lib/errors';
import { getProjectRole, roleAtLeast, type ProjectRoleName } from '@/lib/projectAccess';
import { asAuthed } from '@/middleware/auth';

export interface ProjectScopedRequest extends Request {
  projectRole: ProjectRoleName;
}

/**
 * Loads the caller's role in req.params[projectIdParam] and requires it to
 * be at least `minimum` (Viewer < Member < Admin < Owner, per BUILD.md:
 * Owner/Admin manage people, Members edit, Viewers only read). A stranger
 * or non-member gets 404, not 403 - a project's existence isn't something
 * to confirm to someone outside it.
 */
export function requireProjectRole(minimum: ProjectRoleName, projectIdParam = 'projectId'): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    void (async () => {
      const projectId = req.params[projectIdParam];
      const userId = asAuthed(req).user.id;
      const role = await getProjectRole(userId, projectId);
      if (!role) {
        next(new NotFoundError('Project not found.'));
        return;
      }
      if (!roleAtLeast(role, minimum)) {
        next(new ForbiddenError());
        return;
      }
      (req as ProjectScopedRequest).projectRole = role;
      next();
    })().catch(next);
  };
}

export function asProjectScoped(req: Request): ProjectScopedRequest {
  return req as ProjectScopedRequest;
}
