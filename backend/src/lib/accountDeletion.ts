import crypto from 'crypto';
import { prisma } from '@/lib/prisma';

// A fixed, well-known email so every deletion finds (or creates) the same
// row - never a real address, and distinct from the "no account" dummy
// hash used for login timing. isActive: false means it can never log in
// even if someone guessed its password.
const DELETED_USER_EMAIL = 'deleted-user@system.internal';

/**
 * Several foreign keys pointing at a user (tasks.creatorId,
 * comments.authorId, activities.actorId, github_connections.connectedById,
 * project_invitations.inviterId) are ON DELETE RESTRICT - rows other
 * people still rely on for context, so Postgres refuses to delete a user
 * who authored any of them until they're reattributed somewhere first.
 * This is that somewhere: a single placeholder account, created lazily.
 */
async function getOrCreateDeletedUserPlaceholder() {
  const existing = await prisma.user.findUnique({ where: { email: DELETED_USER_EMAIL } });
  if (existing) return existing;
  return prisma.user.create({
    data: {
      email: DELETED_USER_EMAIL,
      username: 'deleted_user',
      firstName: 'Deleted',
      lastName: 'User',
      password: crypto.randomBytes(32).toString('hex'),
      isActive: false,
    },
  });
}

/**
 * Deletes a person's own account. Order matters: everything below has to
 * happen before `user.delete`, or Postgres rejects it outright.
 *  - Their own projects (and everything cascading from them - columns,
 *    tasks, comments, activities, invitations, github links) are deleted
 *    outright; it's their content to remove.
 *  - A task they're still assigned in someone ELSE's project goes to
 *    that project's owner, not left dangling.
 *  - Everything else RESTRICT would otherwise block (creatorId, authorId,
 *    actorId, connectedById, inviterId) is reattributed to the one
 *    "Deleted User" placeholder, so other people's history stays intact.
 *  - Their own throwaway time-entry rows (not reattributed - nothing
 *    about them matters to anyone else) are just deleted.
 * Everything else (focus sessions, notes, notifications, memberships,
 * colleague relations) cascades automatically once the row itself goes.
 */
export async function deleteOwnAccount(userId: string): Promise<void> {
  const placeholder = await getOrCreateDeletedUserPlaceholder();

  await prisma.$transaction(async (tx) => {
    const tasksAssignedElsewhere = await tx.task.findMany({
      where: { assigneeId: userId, project: { ownerId: { not: userId } } },
      select: { id: true, project: { select: { ownerId: true } } },
    });
    for (const task of tasksAssignedElsewhere) {
      await tx.task.update({ where: { id: task.id }, data: { assigneeId: task.project.ownerId } });
    }

    await tx.task.updateMany({ where: { creatorId: userId }, data: { creatorId: placeholder.id } });
    await tx.comment.updateMany({ where: { authorId: userId }, data: { authorId: placeholder.id } });
    await tx.activity.updateMany({ where: { actorId: userId }, data: { actorId: placeholder.id } });
    await tx.githubConnection.updateMany({ where: { connectedById: userId }, data: { connectedById: placeholder.id } });
    await tx.projectInvitation.updateMany({ where: { inviterId: userId }, data: { inviterId: placeholder.id } });

    await tx.timeEntry.deleteMany({ where: { userId } });
    await tx.project.deleteMany({ where: { ownerId: userId } });
    await tx.user.delete({ where: { id: userId } });
  });
}
