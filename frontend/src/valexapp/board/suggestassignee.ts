import type { Project } from '@/data';

/**
 * BUILD.md point 6: the "Assigned to" list ends with "Suggest someone", which
 * picks whoever on the project has the least open work right now, and says why.
 */
export function suggestAssignee(project: Project): { person: string; reason: string } {
  const counts = project.who.map((w) => [w, project.tasks.filter((t) => t.w === w && t.c < 2).length] as const);
  counts.sort((a, b) => a[1] - b[1]);
  const [person, count] = counts[0] ?? ['DU', 0];
  const reason = count === 0 ? 'with nothing else open right now' : `with the fewest open tasks (${count})`;
  return { person, reason };
}
