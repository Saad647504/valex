import { projectAPI, taskAPI } from '@/lib/api';
import type { DemoState } from './types';

const PRIORITY_TO_SERVER: Record<string, 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'> = {
  Low: 'LOW',
  Medium: 'MEDIUM',
  High: 'HIGH',
  Urgent: 'URGENT',
};

function parseEstimateMinutes(label: string): number | undefined {
  const trimmed = label.trim();
  if (!trimmed) return undefined;
  let total = 0;
  let matched = false;
  const hourMatch = trimmed.match(/(\d+(?:\.\d+)?)\s*h/i);
  if (hourMatch) {
    total += parseFloat(hourMatch[1]) * 60;
    matched = true;
  }
  const minMatch = trimmed.match(/(\d+)\s*m/i);
  if (minMatch) {
    total += parseInt(minMatch[1], 10);
    matched = true;
  }
  return matched ? Math.round(total) : undefined;
}

/**
 * BUILD.md point 9: after signing up from the demo, bring its projects
 * along - but never the sample people, who have no real account to
 * become. Every migrated task lands assigned to the new owner, whatever
 * it was assigned to in the demo; comments and activity (all narrated as
 * coming from sample people, or from "you" in a session that's no
 * longer this account's history) are left behind rather than
 * misattributed. Best-effort: one project failing to create doesn't stop
 * the rest from trying.
 */
export async function migrateDemoProjects(demoState: DemoState): Promise<{ migrated: number; failed: number }> {
  let migrated = 0;
  let failed = 0;
  for (const project of demoState.projects) {
    try {
      const { project: created } = await projectAPI.createProject({ name: project.name, description: project.desc, key: project.key });
      const columnIds: string[] = [...created.columns].sort((a: any, b: any) => a.position - b.position).map((c: any) => c.id);
      for (const task of project.tasks) {
        const columnId = columnIds[task.c];
        if (!columnId) continue;
        try {
          const { task: createdTask } = await taskAPI.createTask({
            title: task.t,
            description: task.n || undefined,
            projectId: created.id,
            columnId,
            priority: PRIORITY_TO_SERVER[task.p],
            estimatedMinutes: parseEstimateMinutes(task.e),
            dueDate: task.due ?? undefined,
          });
          for (const [text, done] of task.ck) {
            const { item } = await taskAPI.addChecklistItem(createdTask.id, text);
            if (done) await taskAPI.setChecklistItemDone(createdTask.id, item.id, true);
          }
        } catch {
          /* one task failing to migrate shouldn't stop the rest */
        }
      }
      migrated += 1;
    } catch {
      failed += 1;
    }
  }
  return { migrated, failed };
}
