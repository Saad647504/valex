import type { Prisma, PrismaClient } from '@prisma/client';

type Client = PrismaClient | Prisma.TransactionClient;

/** Below this gap, two floats are close enough that further splits would lose precision - time to renumber. */
const MIN_GAP = 1e-6;
const RENUMBER_STEP = 1000;

/**
 * Where to insert within `columnId`, relative to `afterTaskId`:
 *   - a task id: right after that task (wherever it currently sits)
 *   - null: at the very top of the column
 *   - undefined: at the very end of the column (append)
 *
 * Must run inside a transaction. Takes a Postgres advisory lock scoped to
 * the column first, so two people moving cards into the same column at
 * the same time serialize onto consistent, non-colliding positions
 * instead of both reading the same stale neighbours and computing the
 * same midpoint - the race BUILD.md point 7 names. If the gap around the
 * insertion point has been split too many times to still be useful, the
 * whole column is renumbered to evenly spaced integers first.
 */
export async function resolveCardPosition(
  tx: Client,
  columnId: string,
  afterTaskId: string | null | undefined,
  excludeTaskId?: string
): Promise<number> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${columnId}))`;

  let tasks = await tx.task.findMany({
    where: { columnId, ...(excludeTaskId ? { id: { not: excludeTaskId } } : {}) },
    orderBy: { position: 'asc' },
    select: { id: true, position: true },
  });

  let lowerIndex: number;
  if (afterTaskId === undefined) {
    lowerIndex = tasks.length - 1;
  } else if (afterTaskId === null) {
    lowerIndex = -1;
  } else {
    const anchorIndex = tasks.findIndex((t) => t.id === afterTaskId);
    // The anchor no longer exists in this column (moved/deleted meanwhile) - append instead of guessing.
    lowerIndex = anchorIndex === -1 ? tasks.length - 1 : anchorIndex;
  }
  let upperIndex = lowerIndex + 1;

  const lower = tasks[lowerIndex]?.position;
  const upper = tasks[upperIndex]?.position;
  const gapTooSmall = lower !== undefined && upper !== undefined && upper - lower < MIN_GAP;

  if (gapTooSmall) {
    for (const [i, t] of tasks.entries()) {
      await tx.task.update({ where: { id: t.id }, data: { position: (i + 1) * RENUMBER_STEP } });
    }
    tasks = tasks.map((t, i) => ({ ...t, position: (i + 1) * RENUMBER_STEP }));
  }

  const finalLower = tasks[lowerIndex]?.position;
  const finalUpper = tasks[upperIndex]?.position;
  if (finalLower !== undefined && finalUpper !== undefined) return (finalLower + finalUpper) / 2;
  if (finalLower !== undefined) return finalLower + RENUMBER_STEP;
  if (finalUpper !== undefined) return finalUpper - RENUMBER_STEP;
  return RENUMBER_STEP;
}
