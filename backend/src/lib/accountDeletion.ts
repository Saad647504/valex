import { prisma } from '@/lib/prisma';

/**
 * The one "Deleted User" placeholder account that everything RESTRICT
 * would otherwise block gets reattributed to - created once, by
 * migration 20261226030000_system_deleted_user_placeholder, with this
 * fixed id. It used to be found-or-created here on demand, which meant:
 * several first-ever deletions at the same moment could all try to
 * create it and collide: only one could win, and the others 500'd.
 * Looked up by email, a real sign-up for deleted-user@system.internal
 * would have been handed deleted people's authorship outright (that
 * email, and the hyphenated username this row actually has, are both
 * now refused at sign-up and in profile changes - see
 * isReservedSystemEmail in lib/validation.ts).
 */
const DELETED_USER_ID = 'system-deleted-user';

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
  await prisma.$transaction(async (tx) => {
    const tasksAssignedElsewhere = await tx.task.findMany({
      where: { assigneeId: userId, project: { ownerId: { not: userId } } },
      select: { id: true, project: { select: { ownerId: true } } },
    });
    for (const task of tasksAssignedElsewhere) {
      await tx.task.update({ where: { id: task.id }, data: { assigneeId: task.project.ownerId } });
    }

    await tx.task.updateMany({ where: { creatorId: userId }, data: { creatorId: DELETED_USER_ID } });
    await tx.comment.updateMany({ where: { authorId: userId }, data: { authorId: DELETED_USER_ID } });
    await tx.activity.updateMany({ where: { actorId: userId }, data: { actorId: DELETED_USER_ID } });
    await tx.githubConnection.updateMany({ where: { connectedById: userId }, data: { connectedById: DELETED_USER_ID } });
    await tx.projectInvitation.updateMany({ where: { inviterId: userId }, data: { inviterId: DELETED_USER_ID } });

    await tx.timeEntry.deleteMany({ where: { userId } });
    await tx.project.deleteMany({ where: { ownerId: userId } });
    await tx.user.delete({ where: { id: userId } });
  });
}
