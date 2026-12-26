import { Router } from 'express';
import { createTrackedRouter } from '@/lib/routeRegistry';
import type { Server as SocketIOServer } from 'socket.io';
import { z } from 'zod';
import type { AppEnv } from '@/config/env';
import { hashPassword, signToken, verifyPassword } from '@/lib/auth';
import { deleteOwnAccount } from '@/lib/accountDeletion';
import { asyncRoute, BadRequestError, ConflictError, UnauthorizedError } from '@/lib/errors';
import { prisma } from '@/lib/prisma';
import { disconnectUserSockets } from '@/realtime/socket';
import { sharedPersonIds } from '@/lib/sharedPeople';
import { isReservedSystemEmail, strictObject } from '@/lib/validation';
import { asAuthed, requireAuth } from '@/middleware/auth';
import { passwordChangeLimiter } from '@/middleware/rateLimit';
import { validateBody } from '@/middleware/validate';

const PUBLIC_USER_SELECT = {
  id: true,
  email: true,
  username: true,
  firstName: true,
  lastName: true,
  role: true,
  avatar: true,
  avatarColor: true,
  chosenDesk: true,
  reducedMotion: true,
  isActive: true,
  isDemo: true,
  createdAt: true,
} as const;

const updateProfileSchema = strictObject({
  firstName: z.string().trim().min(1).max(60).optional(),
  lastName: z.string().trim().min(1).max(60).optional(),
  username: z
    .string()
    .trim()
    .min(3)
    .max(32)
    .regex(/^[a-z0-9_]+$/i)
    .optional(),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email()
    .max(255)
    .refine((email) => !isReservedSystemEmail(email), '@system.internal is reserved and cannot be used.')
    .optional(),
  avatar: z.string().trim().max(2000).optional(),
  avatarColor: z.string().trim().max(32).optional(),
  chosenDesk: z.string().trim().max(64).optional(),
  reducedMotion: z.boolean().optional(),
  currentPassword: z.string().min(1).max(200).optional(),
});

const updatePasswordSchema = strictObject({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(8).max(200),
});

const deleteAccountSchema = strictObject({
  password: z.string().min(1).max(200),
});

export function usersRoutes(env: AppEnv, io?: SocketIOServer): Router {
  const router = createTrackedRouter('/api/users');
  router.use(requireAuth(env));

  router.get(
    '/me',
    asyncRoute(async (req, res) => {
      const user = await prisma.user.findUnique({ where: { id: asAuthed(req).user.id }, select: PUBLIC_USER_SELECT });
      if (!user) throw new UnauthorizedError();
      res.json(user);
    })
  );

  router.get(
    '/search',
    asyncRoute(async (req, res) => {
      const q = req.query.q;
      if (typeof q !== 'string') throw new BadRequestError('Search query is required.');
      const searchTerm = q.trim();
      if (searchTerm.length < 2) throw new BadRequestError('Search term must be at least 2 characters.');

      const userId = asAuthed(req).user.id;
      const scopedIds = await sharedPersonIds(userId);
      if (scopedIds.length === 0) {
        res.json({ users: [] });
        return;
      }

      const users = await prisma.user.findMany({
        where: {
          id: { in: scopedIds },
          isActive: true,
          OR: [
            { username: { contains: searchTerm, mode: 'insensitive' } },
            { firstName: { contains: searchTerm, mode: 'insensitive' } },
            { lastName: { contains: searchTerm, mode: 'insensitive' } },
            { email: { contains: searchTerm, mode: 'insensitive' } },
          ],
        },
        select: { id: true, username: true, firstName: true, lastName: true, email: true, avatar: true, role: true },
        take: 20,
        orderBy: [{ username: 'asc' }],
      });
      res.json({ users });
    })
  );

  router.put(
    '/profile',
    validateBody(updateProfileSchema),
    asyncRoute(async (req, res) => {
      const { currentPassword, ...body } = req.body as z.infer<typeof updateProfileSchema>;
      const userId = asAuthed(req).user.id;

      if (body.email !== undefined) {
        const existing = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
        if (body.email !== existing.email) {
          if (!currentPassword || !(await verifyPassword(currentPassword, existing.password))) {
            throw new UnauthorizedError('Current password is incorrect.');
          }
        }
      }

      try {
        const user = await prisma.user.update({
          where: { id: userId },
          data: body,
          select: PUBLIC_USER_SELECT,
        });
        res.json({ user, message: 'Profile updated successfully' });
      } catch (err) {
        if (err instanceof Object && 'code' in err && err.code === 'P2002') {
          throw new ConflictError('That username or email is already taken.');
        }
        throw err;
      }
    })
  );

  router.put(
    '/password',
    passwordChangeLimiter,
    validateBody(updatePasswordSchema),
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const body = req.body as z.infer<typeof updatePasswordSchema>;

      const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
      if (!(await verifyPassword(body.currentPassword, user.password))) {
        throw new UnauthorizedError('Current password is incorrect.');
      }

      // Every session issued before now ends - see requireAuth's and the
      // socket handshake's shared passwordChangedAt check (lib/session.ts).
      await prisma.user.update({
        where: { id: userId },
        data: { password: await hashPassword(body.newPassword), passwordChangedAt: new Date() },
      });

      // Anyone else's open tab - stop them receiving live updates at
      // once, don't just wait for their next request/reconnect.
      if (io) disconnectUserSockets(io, userId);

      // The caller who just changed it stays logged in: their *old*
      // token is now stale too (same passwordChangedAt check), so a new
      // one is issued here instead of forcing them to log in again.
      const token = signToken({ userId }, env);
      res.json({ message: 'Password updated successfully', token });
    })
  );

  router.delete(
    '/me',
    passwordChangeLimiter,
    validateBody(deleteAccountSchema),
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const body = req.body as z.infer<typeof deleteAccountSchema>;

      const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
      if (!(await verifyPassword(body.password, user.password))) {
        throw new UnauthorizedError('Password is incorrect.');
      }

      // Cut off every live connection before the row (and their ability
      // to reconnect with the old token) is gone.
      if (io) disconnectUserSockets(io, userId);
      await deleteOwnAccount(userId);

      res.json({ message: 'Account deleted' });
    })
  );

  return router;
}
