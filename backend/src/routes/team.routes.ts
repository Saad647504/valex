import crypto from 'crypto';
import { Router } from 'express';
import type { Server as SocketIOServer } from 'socket.io';
import { z } from 'zod';
import type { AppEnv } from '@/config/env';
import { asyncRoute, BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '@/lib/errors';
import { getProjectRole, roleAtLeast } from '@/lib/projectAccess';
import { prisma } from '@/lib/prisma';
import { strictObject } from '@/lib/validation';
import { asAuthed, requireAuth } from '@/middleware/auth';
import { asProjectScoped, requireProjectRole } from '@/middleware/projectRole';
import { inviteLimiter } from '@/middleware/rateLimit';
import { validateBody } from '@/middleware/validate';
import { kickFromProject } from '@/realtime/socket';

const SAFE_USER_SELECT = {
  id: true,
  email: true,
  username: true,
  firstName: true,
  lastName: true,
  role: true,
  avatar: true,
  isActive: true,
  createdAt: true,
} as const;

const INVITE_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000;
const INVITABLE_ROLES = ['ADMIN', 'MEMBER', 'VIEWER'] as const;

const inviteSchema = strictObject({
  email: z.string().trim().toLowerCase().email().max(255),
  projectId: z.string().min(1),
  role: z.enum(INVITABLE_ROLES).optional(),
});

const updateRoleSchema = strictObject({
  role: z.enum(INVITABLE_ROLES),
});

export function teamRoutes(env: AppEnv, io?: SocketIOServer): Router {
  const router = Router();
  router.use(requireAuth(env));

  router.get(
    '/invitations/pending',
    asyncRoute(async (req, res) => {
      const invitations = await prisma.projectInvitation.findMany({
        where: { inviteeId: asAuthed(req).user.id, status: 'PENDING' },
        include: {
          project: { select: { name: true, description: true } },
          inviter: { select: { firstName: true, lastName: true } },
        },
        orderBy: { createdAt: 'desc' },
      });
      res.json({ invitations });
    })
  );

  router.get(
    '/colleagues',
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const myProjects = await prisma.project.findMany({
        where: { OR: [{ ownerId: userId }, { members: { some: { userId } } }] },
        select: { ownerId: true, members: { select: { userId: true } } },
      });

      const colleagueIds = new Set<string>();
      for (const project of myProjects) {
        if (project.ownerId !== userId) colleagueIds.add(project.ownerId);
        for (const member of project.members) {
          if (member.userId !== userId) colleagueIds.add(member.userId);
        }
      }

      const blocked = await prisma.colleagueRelation.findMany({
        where: { fromUserId: userId, status: 'BLOCKED' },
        select: { toUserId: true },
      });
      const blockedIds = new Set(blocked.map((b) => b.toUserId));

      const ids = [...colleagueIds].filter((id) => !blockedIds.has(id));
      const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: SAFE_USER_SELECT }) : [];

      res.json({ colleagues: users.map((toUser) => ({ toUser, connectedAt: new Date().toISOString() })) });
    })
  );

  router.delete(
    '/colleagues/:colleagueId',
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      await prisma.colleagueRelation.upsert({
        where: { fromUserId_toUserId: { fromUserId: userId, toUserId: req.params.colleagueId } },
        update: { status: 'BLOCKED' },
        create: { fromUserId: userId, toUserId: req.params.colleagueId, status: 'BLOCKED' },
      });
      res.json({ message: 'Colleague removed' });
    })
  );

  router.get(
    '/projects/:projectId/members',
    requireProjectRole('VIEWER'),
    asyncRoute(async (req, res) => {
      const members = await prisma.projectMember.findMany({
        where: { projectId: req.params.projectId },
        include: { user: { select: SAFE_USER_SELECT } },
        orderBy: { joinedAt: 'asc' },
      });
      res.json({ members });
    })
  );

  router.get(
    '/projects/:projectId/can-invite/:email',
    requireProjectRole('ADMIN'),
    asyncRoute(async (req, res) => {
      const email = req.params.email.trim().toLowerCase();
      const existingUser = await prisma.user.findUnique({ where: { email }, select: { id: true } });
      if (existingUser) {
        const alreadyMember = await prisma.projectMember.findFirst({
          where: { projectId: req.params.projectId, userId: existingUser.id },
          select: { id: true },
        });
        res.json({ canInvite: !alreadyMember });
        return;
      }
      const pendingInvite = await prisma.projectInvitation.findFirst({
        where: { projectId: req.params.projectId, email, status: 'PENDING' },
        select: { id: true },
      });
      res.json({ canInvite: !pendingInvite });
    })
  );

  router.post(
    '/invite',
    inviteLimiter,
    validateBody(inviteSchema),
    asyncRoute(async (req, res) => {
      const body = req.body as z.infer<typeof inviteSchema>;
      const inviterId = asAuthed(req).user.id;
      const role = body.role ?? 'MEMBER';

      // projectId travels in the body, not a route param, so this can't
      // use the requireProjectRole() path middleware - checked by hand
      // against the same ADMIN minimum instead.
      const callerRole = await getProjectRole(inviterId, body.projectId);
      if (!callerRole) throw new NotFoundError('Project not found.');
      if (!roleAtLeast(callerRole, 'ADMIN')) throw new ForbiddenError();

      const project = await prisma.project.findUniqueOrThrow({ where: { id: body.projectId } });

      const invitedUser = await prisma.user.findUnique({ where: { email: body.email }, select: { id: true } });

      if (!invitedUser) {
        // No account yet: hold a pending invitation instead of 404ing -
        // the old route required the email to already belong to a user.
        const existingPending = await prisma.projectInvitation.findFirst({
          where: { projectId: body.projectId, email: body.email, status: 'PENDING' },
        });
        if (existingPending) throw new ConflictError('That email already has a pending invitation.');

        const invitation = await prisma.projectInvitation.create({
          data: {
            email: body.email,
            role,
            projectId: body.projectId,
            inviterId,
            token: crypto.randomBytes(32).toString('hex'),
            expiresAt: new Date(Date.now() + INVITE_EXPIRY_MS),
          },
        });
        res.status(201).json({ invitation, message: 'Invitation sent - they can join once they create an account.' });
        return;
      }

      const existingMember = await prisma.projectMember.findFirst({
        where: { projectId: body.projectId, userId: invitedUser.id },
      });
      if (existingMember) throw new ConflictError('User is already a project member.');

      const membership = await prisma.projectMember.create({
        data: { projectId: body.projectId, userId: invitedUser.id, role },
        include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
      });

      try {
        await prisma.notification.create({
          data: {
            userId: invitedUser.id,
            type: 'PROJECT_UPDATED',
            title: 'Added to a project',
            message: `You've been added to "${project.name}"`,
            data: { projectId: project.id },
          },
        });
      } catch {
        // Best-effort - a failed notification shouldn't fail the invite itself.
      }

      res.status(201).json({ membership, message: 'User added to project successfully' });
    })
  );

  router.delete(
    '/projects/:projectId/members/:userId',
    requireProjectRole('ADMIN'),
    asyncRoute(async (req, res) => {
      const { projectId, userId } = req.params;
      const targetRole = await getProjectRole(userId, projectId);
      if (targetRole === 'OWNER') throw new BadRequestError('Cannot remove project owner.');

      await prisma.projectMember.deleteMany({ where: { projectId, userId } });
      // Taken out of the live project room at once, not just denied the
      // next time they'd try to join it.
      if (io) kickFromProject(io, projectId, userId);
      res.json({ message: 'Member removed successfully' });
    })
  );

  router.put(
    '/projects/:projectId/members/:userId/role',
    validateBody(updateRoleSchema),
    // Role changes are owner-only - an Admin promoting themselves or
    // another Admin is a privilege escalation path "manage people"
    // shouldn't include.
    requireProjectRole('OWNER'),
    asyncRoute(async (req, res) => {
      const { projectId, userId } = req.params;
      const body = req.body as z.infer<typeof updateRoleSchema>;

      const membership = await prisma.projectMember
        .update({
          where: { userId_projectId: { userId, projectId } },
          data: { role: body.role },
          include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
        })
        .catch(() => null);
      if (!membership) throw new NotFoundError('Membership not found.');

      res.json({ membership, message: 'Role updated successfully' });
    })
  );

  return router;
}
