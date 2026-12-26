import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '@/app';
import { loadEnv } from '@/config/env';
import { listRegisteredRoutes } from '@/lib/routeRegistry';
import { prisma } from '@/lib/prisma';
import { ROUTE_PERMISSIONS } from '@/routePermissions.manifest';

const env = loadEnv();

afterAll(async () => {
  await prisma.$disconnect();
});

describe('route permission registry', () => {
  it('has exactly one manifest entry per mounted route - add one in routePermissions.manifest.ts for any new route', () => {
    createApp(env);
    const liveKeys = new Set(listRegisteredRoutes().map((r) => `${r.method} ${r.path}`));
    const manifestKeys = new Set(Object.keys(ROUTE_PERMISSIONS));

    const missingFromManifest = [...liveKeys].filter((k) => !manifestKeys.has(k)).sort();
    const staleInManifest = [...manifestKeys].filter((k) => !liveKeys.has(k)).sort();

    expect(missingFromManifest).toEqual([]);
    expect(staleInManifest).toEqual([]);
  });
});
