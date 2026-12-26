/**
 * A task's display label ("FT-14") always derives from the project's
 * CURRENT key, never a copy stored on the task itself - a project's key
 * can change after the task exists, and a baked-in copy would then show
 * the wrong project forever.
 */
export function taskLabel(project: { key: string }, task: { number: number }): string {
  return `${project.key}-${task.number}`;
}

/** Adds the live-derived `key` to a single task response, or an array of them. */
export function withTaskLabel<T extends { number: number; project: { key: string } }>(task: T): T & { key: string } {
  return { ...task, key: taskLabel(task.project, task) };
}
