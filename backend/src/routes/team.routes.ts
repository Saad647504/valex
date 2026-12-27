import crypto from 'crypto';
import { Router } from 'express';
import { createTrackedRouter } from '@/lib/routeRegistry';
import type { ProjectRole } from '@prisma/client';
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
import { emitToProject, emitToUser, kickFromProject } from '@/realtime/socket';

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

/**
 * Moves everything still open (not DONE/CANCELLED) that `fromUserId` was
 * assigned in this project over to `toUserId` - a finished task's
 * assignee is history, so those are left alone. Used both when someone is
 * removed and when they leave on their own.
 */
async function reassignOpenTasks(
  tx: Pick<typeof prisma, 'task'>,
  projectId: string,
  fromUserId: string,
  toUserId: string
): Promise<void> {
  await tx.task.updateMany({
    where: { projectId, assigneeId: fromUserId, status: { in: ['TODO', 'IN_PROGRESS', 'IN_REVIEW'] } },
    data: { assigneeId: toUserId },
  });
}

/** Runs the shared accept logic once an invitation (loaded however the caller matched it) is confirmed pending and unexpired. */
async function acceptInvitation(
  invitation: { id: string; projectId: string; role: ProjectRole },
  userId: string,
  io: SocketIOServer | undefined
) {
  const membership = await prisma.$transaction(async (tx) => {
    const created = await tx.projectMember.upsert({
      where: { userId_projectId: { userId, projectId: invitation.projectId } },
      update: {},
      create: { userId, projectId: invitation.projectId, role: invitation.role },
      include: { user: { select: { id: true, firstName: true, lastName: true, avatar: true } } },
    });
    await tx.projectInvitation.update({ where: { id: invitation.id }, data: { status: 'ACCEPTED', inviteeId: userId } });
    return created;
  });
  emitToProject(io, invitation.projectId, 'member-joined', { projectId: invitation.projectId, member: membership });
}

export function teamRoutes(env: AppEnv, io?: SocketIOServer): Router {
  const router = createTrackedRouter('/api/team');

  // Public: a link's recipient may not have an account yet, so this has to
  // work before requireAuth - only enough to show "you're invited" (never
  // the project id or the token itself back out), never which account
  // exists or doesn't.
  router.get(
    '/invitations/by-token/:token',
    asyncRoute(async (req, res) => {
      const invitation = await prisma.projectInvitation.findUnique({
        where: { token: req.params.token },
        include: { project: { select: { name: true } }, inviter: { select: { firstName: true, lastName: true } } },
      });
      if (!invitation) throw new NotFoundError('Invitation not found.');
      const expired = invitation.status === 'PENDING' && invitation.expiresAt < new Date();
      res.json({
        email: invitation.email,
        role: invitation.role,
        projectName: invitation.project.name,
        inviterName: `${invitation.inviter.firstName} ${invitation.inviter.lastName}`.trim(),
        status: expired ? 'EXPIRED' : invitation.status,
      });
    })
  );

  router.post(
    '/invitations/by-token/:token/accept',
    requireAuth(env),
    asyncRoute(async (req, res) => {
      const { id: userId, email } = asAuthed(req).user;
      const invitation = await prisma.projectInvitation.findUnique({ where: { token: req.params.token } });
      if (!invitation) throw new NotFoundError('Invitation not found.');
      if (invitation.email !== email.toLowerCase()) throw new ForbiddenError('This invite is for a different email address.');
      if (invitation.status !== 'PENDING') throw new ConflictError('This invitation is no longer pending.');
      if (invitation.expiresAt < new Date()) {
        await prisma.projectInvitation.update({ where: { id: invitation.id }, data: { status: 'EXPIRED' } });
        throw new BadRequestError('This invitation has expired.');
      }
      await acceptInvitation(invitation, userId, io);
      res.json({ message: 'Invitation accepted' });
    })
  );

  router.post(
    '/invitations/by-token/:token/decline',
    requireAuth(env),
    asyncRoute(async (req, res) => {
      const { email } = asAuthed(req).user;
      const invitation = await prisma.projectInvitation.findUnique({ where: { token: req.params.token } });
      if (!invitation) throw new NotFoundError('Invitation not found.');
      if (invitation.email !== email.toLowerCase()) throw new ForbiddenError('This invite is for a different email address.');
      if (invitation.status !== 'PENDING') throw new ConflictError('This invitation is no longer pending.');
      await prisma.projectInvitation.update({ where: { id: invitation.id }, data: { status: 'DECLINED', inviteeId: asAuthed(req).user.id } });
      res.json({ message: 'Invitation declined' });
    })
  );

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

  /** Loads an invitation the caller may act on (they're its invitee, by id or by email), whatever its status - or throws 404, never 403, so a stranger learns nothing about whether the invitation exists. */
  async function loadOwnInvitation(invitationId: string, userId: string, userEmail: string) {
    const invitation = await prisma.projectInvitation.findFirst({
      where: { id: invitationId, OR: [{ inviteeId: userId }, { email: userEmail }] },
    });
    if (!invitation) throw new NotFoundError('Invitation not found.');
    return invitation;
  }

  router.post(
    '/invitations/:invitationId/accept',
    asyncRoute(async (req, res) => {
      const { id: userId, email } = asAuthed(req).user;
      const invitation = await loadOwnInvitation(req.params.invitationId, userId, email);
      if (invitation.status !== 'PENDING') throw new ConflictError('This invitation is no longer pending.');

      if (invitation.expiresAt < new Date()) {
        await prisma.projectInvitation.update({ where: { id: invitation.id }, data: { status: 'EXPIRED' } });
        throw new BadRequestError('This invitation has expired.');
      }

      await acceptInvitation(invitation, userId, io);
      res.json({ message: 'Invitation accepted' });
    })
  );

  router.post(
    '/invitations/:invitationId/decline',
    asyncRoute(async (req, res) => {
      const { id: userId, email } = asAuthed(req).user;
      const invitation = await loadOwnInvitation(req.params.invitationId, userId, email);
      if (invitation.status !== 'PENDING') throw new ConflictError('This invitation is no longer pending.');
      await prisma.projectInvitation.update({ where: { id: invitation.id }, data: { status: 'DECLINED', inviteeId: userId } });
      res.json({ message: 'Invitation declined' });
    })
  );

  router.get(
    '/projects/:projectId/invitations',
    requireProjectRole('ADMIN'),
    asyncRoute(async (req, res) => {
      const invitations = await prisma.projectInvitation.findMany({
        where: { projectId: req.params.projectId, status: 'PENDING' },
        select: { id: true, email: true, role: true, createdAt: true, expiresAt: true },
        orderBy: { createdAt: 'desc' },
      });
      res.json({ invitations });
    })
  );

  router.delete(
    '/projects/:projectId/invitations/:invitationId',
    requireProjectRole('ADMIN'),
    asyncRoute(async (req, res) => {
      const { count } = await prisma.projectInvitation.deleteMany({
        where: { id: req.params.invitationId, projectId: req.params.projectId, status: 'PENDING' },
      });
      if (count === 0) throw new NotFoundError('Invitation not found.');
      res.json({ message: 'Invitation canceled' });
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
      const project = await prisma.project.findUniqueOrThrow({
        where: { id: req.params.projectId },
        select: { ownerId: true, createdAt: true, owner: { select: SAFE_USER_SELECT } },
      });
      const members = await prisma.projectMember.findMany({
        where: { projectId: req.params.projectId },
        include: { user: { select: SAFE_USER_SELECT } },
        orderBy: { joinedAt: 'asc' },
      });

      // The owner isn't necessarily duplicated as a ProjectMember row -
      // without this, they could be completely missing from their own
      // project's member list. Their authority is always OWNER
      // regardless of what any such row says.
      const ownerAlreadyListed = members.some((m) => m.userId === project.ownerId);
      const normalizedMembers = members.map((m) => (m.userId === project.ownerId ? { ...m, role: 'OWNER' as const } : m));
      const ownerEntry = ownerAlreadyListed
        ? []
        : [{ id: `owner-${project.ownerId}`, role: 'OWNER' as const, joinedAt: project.createdAt, userId: project.ownerId, user: project.owner }];

      res.json({ members: [...ownerEntry, ...normalizedMembers] });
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
        where: { projectId: req.params.projectId, email, status: 'PENDING', expiresAt: { gt: new Date() } },
        select: { id: true },
      });
      res.json({ canInvite: !pendingInvite });
    })
  );

  router.post(
    '/invite',
    inviteLimiter(env),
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

      if (body.email === asAuthed(req).user.email.toLowerCase()) {
        throw new BadRequestError("You can't invite yourself.");
      }

      const project = await prisma.project.findUniqueOrThrow({ where: { id: body.projectId }, select: { name: true } });

      // Every invite is pending until accepted, whether or not the email
      // already has an account - adding an existing user straight to the
      // project with no consent step, and echoing their name back to the
      // inviter, is exactly the bug this route used to have. The response
      // below never differs based on account existence or echoes the
      // invitee's name - but it does hand the token back to the inviter
      // themselves, the one person who legitimately needs it to build the
      // "Copy invite link" BUILD.md calls for (there's no email service).
      const invitedUser = await prisma.user.findUnique({ where: { email: body.email }, select: { id: true } });

      if (invitedUser) {
        const existingMember = await prisma.projectMember.findFirst({
          where: { projectId: body.projectId, userId: invitedUser.id },
        });
        if (existingMember) throw new ConflictError('User is already a project member.');
      }

      const existingPending = await prisma.projectInvitation.findFirst({
        where: { projectId: body.projectId, email: body.email, status: 'PENDING', expiresAt: { gt: new Date() } },
      });
      if (existingPending) throw new ConflictError('That email already has a pending invitation.');

      const token = crypto.randomBytes(32).toString('hex');
      const invitation = await prisma.projectInvitation.create({
        data: {
          email: body.email,
          role,
          projectId: body.projectId,
          inviterId,
          inviteeId: invitedUser?.id,
          token,
          expiresAt: new Date(Date.now() + INVITE_EXPIRY_MS),
        },
      });

      // Someone who already has an account also sees this in
      // Notifications, live - never includes the token itself.
      if (invitedUser) {
        const notification = await prisma.notification.create({
          data: {
            userId: invitedUser.id,
            type: 'TEAM_INVITE',
            title: 'Project invitation',
            message: `You've been invited to join "${project.name}"`,
            data: { invitationId: invitation.id },
          },
        });
        emitToUser(io, invitedUser.id, 'notification-created', { notification });
      }

      res.status(201).json({ token, message: 'Invitation sent - they need to accept it to join.' });
    })
  );

  router.delete(
    '/projects/:projectId/members/:userId',
    requireProjectRole('ADMIN'),
    asyncRoute(async (req, res) => {
      const { projectId, userId } = req.params;
      const targetRole = await getProjectRole(userId, projectId);
      if (targetRole === 'OWNER') throw new BadRequestError('Cannot remove project owner.');

      // BUILD.md: open tasks go to the project owner, regardless of who
      // actually did the removing - same destination as leaving on
      // one's own.
      const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { ownerId: true } });
      await prisma.$transaction(async (tx) => {
        await reassignOpenTasks(tx, projectId, userId, project.ownerId);
        await tx.projectMember.deleteMany({ where: { projectId, userId } });
      });
      // Sent straight to them, before the kick - kickFromProject() takes
      // their socket out of the project's room, so a member-removed
      // broadcast to that room would never actually reach the person it's
      // about.
      emitToUser(io, userId, 'removed-from-project', { projectId });
      // Taken out of the live project room at once, not just denied the
      // next time they'd try to join it.
      if (io) kickFromProject(io, projectId, userId);
      emitToProject(io, projectId, 'member-removed', { projectId, userId });
      res.json({ message: 'Member removed successfully' });
    })
  );

  router.post(
    '/projects/:projectId/leave',
    requireProjectRole('VIEWER'),
    asyncRoute(async (req, res) => {
      const { projectId } = req.params;
      const userId = asAuthed(req).user.id;
      const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { ownerId: true } });
      if (project.ownerId === userId) throw new BadRequestError('The owner cannot leave their own project - delete it instead.');

      await prisma.$transaction(async (tx) => {
        await reassignOpenTasks(tx, projectId, userId, project.ownerId);
        await tx.projectMember.deleteMany({ where: { projectId, userId } });
      });
      if (io) kickFromProject(io, projectId, userId);
      emitToProject(io, projectId, 'member-removed', { projectId, userId });
      res.json({ message: 'You left the project' });
    })
  );

  router.put(
    '/projects/:projectId/members/:userId/role',
    validateBody(updateRoleSchema),
    requireProjectRole('ADMIN'),
    asyncRoute(async (req, res) => {
      const { projectId, userId } = req.params;
      const body = req.body as z.infer<typeof updateRoleSchema>;
      const callerId = asAuthed(req).user.id;

      // An Admin can manage everyone else's role, but never their own
      // (that's a privilege-escalation path "manage people" shouldn't
      // include) and never the owner's - only the Owner can do either.
      if (asProjectScoped(req).projectRole !== 'OWNER') {
        if (userId === callerId) throw new ForbiddenError('Admins cannot change their own role.');
        const targetRole = await getProjectRole(userId, projectId);
        if (targetRole === 'OWNER') throw new ForbiddenError("Admins cannot change the project owner's role.");
      }

      const membership = await prisma.projectMember
        .update({
          where: { userId_projectId: { userId, projectId } },
          data: { role: body.role },
          include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
        })
        .catch(() => null);
      if (!membership) throw new NotFoundError('Membership not found.');

      emitToProject(io, projectId, 'member-role-updated', { projectId, userId, role: body.role });
      res.json({ membership, message: 'Role updated successfully' });
    })
  );

  return router;
}
