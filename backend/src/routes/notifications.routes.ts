import { Router } from 'express';
import { createTrackedRouter } from '@/lib/routeRegistry';
import type { AppEnv } from '@/config/env';
import { asyncRoute } from '@/lib/errors';
import { prisma } from '@/lib/prisma';
import { asAuthed, requireAuth } from '@/middleware/auth';

export function notificationsRoutes(env: AppEnv): Router {
  const router = createTrackedRouter('/api/notifications');
  router.use(requireAuth(env));

  router.get(
    '/',
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const take = Math.min(Number.parseInt(String(req.query.limit ?? '20'), 10) || 20, 100);
      const notifications = await prisma.notification.findMany({
        where: { userId, ...(req.query.unreadOnly === 'true' && { isRead: false }) },
        orderBy: { createdAt: 'desc' },
        take,
      });
      res.json({ notifications });
    })
  );

  router.put(
    '/:notificationId/read',
    asyncRoute(async (req, res) => {
      await prisma.notification.updateMany({
        where: { id: req.params.notificationId, userId: asAuthed(req).user.id },
        data: { isRead: true },
      });
      res.json({ success: true });
    })
  );

  router.put(
    '/read-all',
    asyncRoute(async (req, res) => {
      await prisma.notification.updateMany({
        where: { userId: asAuthed(req).user.id, isRead: false },
        data: { isRead: true },
      });
      res.json({ success: true });
    })
  );

  return router;
}
