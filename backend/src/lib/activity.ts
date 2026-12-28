import type { Prisma, PrismaClient } from '@prisma/client';

export interface ActivityInput {
  projectId: string;
  actorId: string;
  type: string;
  description: string;
  taskId?: string;
  data?: Prisma.InputJsonValue;
}

/**
 * Writes one activity row. Always called with a transaction client
 * (Prisma.TransactionClient) from inside the same $transaction as the
 * change it describes, so the feed can never show an activity for a
 * change that didn't actually commit, or commit a change with no record
 * of it because the activity write failed separately.
 */
export async function recordActivity(
  tx: Pick<PrismaClient, 'activity'> | Prisma.TransactionClient,
  input: ActivityInput
): Promise<void> {
  await tx.activity.create({
    data: {
      projectId: input.projectId,
      actorId: input.actorId,
      type: input.type,
      description: input.description,
      taskId: input.taskId,
      data: input.data,
    },
  });
}
