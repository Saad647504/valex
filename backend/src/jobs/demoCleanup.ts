import { prisma } from '@/lib/prisma';

const DEMO_LIFETIME_MS = 24 * 60 * 60 * 1000;

/**
 * The server no longer creates demo accounts (the frontend's own
 * standalone browser demo replaced that route) but old ones from before
 * that change still exist and keep expiring on schedule until they're
 * gone - this job stays until there are none left to clean up.
 */
export async function cleanupExpiredDemoUsers(): Promise<void> {
  try {
    const cutoff = new Date(Date.now() - DEMO_LIFETIME_MS);
    const expired = await prisma.user.findMany({
      where: { isDemo: true, createdAt: { lt: cutoff } },
      select: { id: true },
    });
    if (expired.length === 0) return;
    const ids = expired.map((u) => u.id);
    await prisma.project.deleteMany({ where: { ownerId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    console.log(`Demo cleanup: removed ${ids.length} expired demo user(s)`);
  } catch (error) {
    console.error('Demo cleanup error:', error);
  }
}

export function startDemoCleanupJob(): NodeJS.Timeout {
  void cleanupExpiredDemoUsers();
  return setInterval(() => void cleanupExpiredDemoUsers(), 60 * 60 * 1000);
}
