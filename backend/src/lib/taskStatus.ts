import type { TaskStatus } from '@prisma/client';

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
