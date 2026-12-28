import { prisma } from '@/lib/prisma';

/** Owner acts as Admin and more; ordering below is what requireProjectRole() compares against. */
export const PROJECT_ROLE_RANK = {
  VIEWER: 0,
  MEMBER: 1,
  ADMIN: 2,
  OWNER: 3,
} as const;

export type ProjectRoleName = keyof typeof PROJECT_ROLE_RANK;

/**
 * A project's owner (Project.ownerId) is not necessarily duplicated as a
 * ProjectMember row, so a caller's role comes from either: being the owner,
 * or having a membership row. Returns null for anyone who is neither -
 * not a member, so nothing about the project should be disclosed to them.
 */
export async function getProjectRole(userId: string, projectId: string): Promise<ProjectRoleName | null> {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { ownerId: true },
  });
  if (!project) return null;
  if (project.ownerId === userId) return 'OWNER';

  const membership = await prisma.projectMember.findUnique({
    where: { userId_projectId: { userId, projectId } },
    select: { role: true },
  });
  return membership?.role ?? null;
}

export function roleAtLeast(role: ProjectRoleName | null, minimum: ProjectRoleName): boolean {
  if (!role) return false;
  return PROJECT_ROLE_RANK[role] >= PROJECT_ROLE_RANK[minimum];
}
