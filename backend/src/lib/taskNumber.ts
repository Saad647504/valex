import { Prisma, PrismaClient } from '@prisma/client';

/**
 * Atomically hands out the next task number for a project - a single
 * upsert statement, so two concurrent POST /api/tasks for the same project
 * can never both receive the same number (the gap a `findUnique` + "max + 1"
 * read-then-write approach would leave open). Never reused: a deleted
 * task's number stays retired in the counter row.
 */
export async function nextTaskNumber(
  client: Pick<PrismaClient, '$queryRaw'>,
  projectId: string
): Promise<number> {
  const rows = await client.$queryRaw<{ lastValue: number }[]>(
    Prisma.sql`
      INSERT INTO "project_task_counters" ("projectId", "lastValue")
      VALUES (${projectId}, 1)
      ON CONFLICT ("projectId")
      DO UPDATE SET "lastValue" = "project_task_counters"."lastValue" + 1
      RETURNING "lastValue"
    `
  );
  return rows[0].lastValue;
}
