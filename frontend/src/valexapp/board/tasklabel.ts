/**
 * A task's human-facing "FT-12" label - but not while its id is still a
 * negative, temporary placeholder waiting on the real one from the
 * server (serverstore.ts's createTask()). Showing that guess would be
 * showing a number that's never actually the task's, however briefly.
 */
export function taskLabel(projectKey: string, taskId: number): string {
  return taskId > 0 ? `${projectKey}-${taskId}` : projectKey;
}
