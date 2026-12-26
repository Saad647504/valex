import { Router, type Router as ExpressRouter } from 'express';

export interface RouteEntry {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
}

const registered: RouteEntry[] = [];
const TRACKED_METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

/**
 * A drop-in replacement for express.Router() that records every (method,
 * full path) pair as it's registered. Express 5's own router stack no
 * longer keeps the original path string around once it's compiled into a
 * matcher, so recording it here - at the one point it still exists as a
 * string - is the only reliable way to list every mounted route back out.
 * Every *.routes.ts file builds its router with this instead of Router()
 * directly, so routeRegistry.test.ts can see routes added there without
 * needing to know that file exists.
 */
export function createTrackedRouter(mountPrefix: string): ExpressRouter {
  const router = Router();
  for (const method of TRACKED_METHODS) {
    const original = router[method].bind(router);
    (router[method] as unknown) = (path: string, ...handlers: unknown[]) => {
      const fullPath = path === '/' ? mountPrefix : `${mountPrefix}${path}`;
      registered.push({ method: method.toUpperCase() as RouteEntry['method'], path: fullPath });
      return (original as (...args: unknown[]) => unknown)(path, ...handlers);
    };
  }
  return router;
}

/** A deduplicated snapshot of every route registered so far via createTrackedRouter. */
export function listRegisteredRoutes(): RouteEntry[] {
  const seen = new Set<string>();
  const result: RouteEntry[] = [];
  for (const entry of registered) {
    const key = `${entry.method} ${entry.path}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(entry);
  }
  return result;
}
