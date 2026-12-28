export interface TaskReference {
  taskNumber: number;
  /** "fixes"/"closes"/"resolves" was used - the commit finishes the task, once it reaches the default branch. */
  finishes: boolean;
}

function escapeForRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Parses "fixes FT-14" style references out of a commit message, scoped
 * to one project's own key - unlike the demo's parser (store.ts's
 * commit()), which matches any 2-5 letter key, a real commit's author
 * could plausibly write another project's key by coincidence, and that
 * must never move a task that isn't this connection's own.
 */
export function parseTaskReferences(message: string, projectKey: string): TaskReference[] {
  const pattern = new RegExp(`\\b(?:(close[sd]?|fix(?:e[sd])?|resolve[sd]?)\\s+)?${escapeForRegex(projectKey)}-(\\d+)\\b`, 'gi');
  const refs: TaskReference[] = [];
  for (const match of message.matchAll(pattern)) {
    refs.push({ taskNumber: Number(match[2]), finishes: Boolean(match[1]) });
  }
  return refs;
}
