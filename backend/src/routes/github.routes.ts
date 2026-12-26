import { Router } from 'express';
import { createTrackedRouter } from '@/lib/routeRegistry';

/**
 * No GitHub integration exists yet - BUILD.md scopes GithubConnection
 * and GithubCommit as schema-only scaffolding "for Phase 4". This stays
 * a hardcoded stub, same as the old server, until that phase.
 */
export function githubRoutes(): Router {
  const router = createTrackedRouter('/api/github');
  router.get('/status', (_req, res) => res.json({ connected: false }));
  return router;
}
