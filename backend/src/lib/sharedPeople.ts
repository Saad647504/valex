import { prisma } from '@/lib/prisma';

/**
 * Every project the caller owns or belongs to, and from that every person
 * who is that project's owner or a member of it - the set search and
 * "colleagues" are both meant to be scoped to. Used instead of searching
 * every active user in the system.
 */
export async function sharedPersonIds(userId: string): Promise<string[]> {
  const projects = await prisma.project.findMany({
    where: { OR: [{ ownerId: userId }, { members: { some: { userId } } }] },
    select: { ownerId: true, members: { select: { userId: true } } },
  });

  const ids = new Set<string>();
  for (const project of projects) {
    ids.add(project.ownerId);
    for (const member of project.members) ids.add(member.userId);
  }
  ids.delete(userId);
  return [...ids];
}
