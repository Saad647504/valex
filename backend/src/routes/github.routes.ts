import { Router } from 'express';

/**
 * No GitHub integration exists yet - BUILD.md scopes GithubConnection
 * and GithubCommit as schema-only scaffolding "for Phase 4". This stays
 * a hardcoded stub, same as the old server, until that phase.
 */
export function githubRoutes(): Router {
  const router = Router();
  router.get('/status', (_req, res) => res.json({ connected: false }));
  return router;
}
