import type { TaskStatus } from '@prisma/client';
import { BadRequestError } from '@/lib/errors';

/**
 * Boards don't have an explicit "this column means TODO/DOING/DONE" field,
 * so moving a card infers its new status from the column's own name - kept
 * from the original server. A column renamed to something that doesn't
 * match any of these words leaves the task's status unchanged.
 */
export function statusFromColumnName(columnName: string, currentStatus: TaskStatus): TaskStatus {
  const name = columnName.toLowerCase();
  if (['progress', 'doing', 'active', 'working', 'wip'].some((word) => name.includes(word))) {
    return 'IN_PROGRESS';
  }
  if (['done', 'complete', 'finished', 'closed'].some((word) => name.includes(word))) {
    return 'DONE';
  }
  // Every project's own default first column is literally named "To Do"
  // (with a space) - without matching that exact spelling too, moving a
  // card back into it from Done never reset its status, in this server or
  // the one it replaces.
  if (['todo', 'to do', 'backlog', 'queue', 'planned'].some((word) => name.includes(word))) {
    return 'TODO';
  }
  return currentStatus;
}

/** Statuses statusFromColumnName() can actually produce - the column decides these. CANCELLED and IN_REVIEW have no column-name equivalent, so a client sets those directly. */
const COLUMN_DERIVED_STATUSES: TaskStatus[] = ['TODO', 'IN_PROGRESS', 'DONE'];

export interface StatusResolution {
  status: TaskStatus;
  /** How the task's completedAt field should change, in terms a Prisma update understands (undefined = leave as-is). */
  completedAt: Date | null | undefined;
}

/**
 * The single place every route that can change a task's status or column
 * goes through, so the two can never disagree: for the three statuses a
 * column name can express, the column the task ends up in always decides
 * - a request that also names a conflicting status is rejected rather
 * than silently let one win. CANCELLED/IN_REVIEW aren't column-derived,
 * so a request naming one of those is honored as-is.
 *
 * completedAt only moves on an actual transition - set the moment the
 * task newly becomes DONE, cleared the moment it newly leaves DONE,
 * left untouched otherwise (re-saving an already-Done task, or moving/
 * reordering it while it stays Done, must not reset the original
 * completion time to now).
 */
export function resolveTaskStatusChange(params: {
  existingStatus: TaskStatus;
  columnName: string;
  requestedStatus?: TaskStatus;
}): StatusResolution {
  const { existingStatus, columnName, requestedStatus } = params;

  let status: TaskStatus;
  if (requestedStatus !== undefined && !COLUMN_DERIVED_STATUSES.includes(requestedStatus)) {
    status = requestedStatus;
  } else {
    status = statusFromColumnName(columnName, existingStatus);
    if (requestedStatus !== undefined && requestedStatus !== status) {
      throw new BadRequestError(
        "Status is decided by the column the task is in - move it to a different column to change it."
      );
    }
  }

  const becameDone = status === 'DONE' && existingStatus !== 'DONE';
  const leftDone = status !== 'DONE' && existingStatus === 'DONE';
  return {
    status,
    completedAt: becameDone ? new Date() : leftDone ? null : undefined,
  };
}
