import { Router } from 'express';
import { createTrackedRouter } from '@/lib/routeRegistry';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import type { AppEnv } from '@/config/env';
import { localDateKey, trailingDayKeys } from '@/lib/analyticsDays';
import { asyncRoute, NotFoundError } from '@/lib/errors';
import { getProjectRole } from '@/lib/projectAccess';
import { prisma } from '@/lib/prisma';
import { asAuthed, requireAuth } from '@/middleware/auth';

function isValidTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

const WINDOW_SCHEMA = z.object({
  timezone: z.string().trim().min(1).max(64).refine(isValidTimezone, 'timezone must be a recognized IANA zone name').optional(),
  days: z.coerce.number().int().refine((n) => n === 7 || n === 14, 'days must be 7 or 14').optional(),
});

interface PriorityBreakdown {
  LOW: number;
  MEDIUM: number;
  HIGH: number;
  URGENT: number;
}

function emptyPriorities(): PriorityBreakdown {
  return { LOW: 0, MEDIUM: 0, HIGH: 0, URGENT: 0 };
}

async function buildWindowAnalytics(params: {
  timezone: string;
  days: number;
  focusSessionWhere: Prisma.FocusSessionWhereInput;
  taskWhere: Prisma.TaskWhereInput;
}) {
  const { timezone, days } = params;
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const dayKeys = trailingDayKeys(days, timezone);

  const [sessions, finishedTasks] = await Promise.all([
    prisma.focusSession.findMany({
      // BREAK/LONG_BREAK rows live in the same table and can also end up
      // COMPLETED - only FOCUS time counts toward focusMinutes.
      where: { ...params.focusSessionWhere, sessionType: 'FOCUS', status: 'COMPLETED', endedAt: { gte: since } },
      select: { endedAt: true, actualDuration: true, duration: true },
    }),
    prisma.task.findMany({
      where: { ...params.taskWhere, status: 'DONE', completedAt: { gte: since } },
      select: { completedAt: true, priority: true },
    }),
  ]);

  const focusMinutesByDay = new Map<string, number>(dayKeys.map((key) => [key, 0]));
  for (const session of sessions) {
    if (!session.endedAt) continue;
    const key = localDateKey(session.endedAt, timezone);
    if (!focusMinutesByDay.has(key)) continue;
    const minutes = Math.round((session.actualDuration ?? session.duration) / 60);
    focusMinutesByDay.set(key, (focusMinutesByDay.get(key) ?? 0) + minutes);
  }

  const tasksFinishedByDay = new Map<string, number>(dayKeys.map((key) => [key, 0]));
  const priorities = emptyPriorities();
  for (const task of finishedTasks) {
    if (!task.completedAt) continue;
    priorities[task.priority] += 1;
    const key = localDateKey(task.completedAt, timezone);
    if (!tasksFinishedByDay.has(key)) continue;
    tasksFinishedByDay.set(key, (tasksFinishedByDay.get(key) ?? 0) + 1);
  }

  const daily = dayKeys.map((date) => ({
    date,
    focusMinutes: focusMinutesByDay.get(date) ?? 0,
    tasksFinished: tasksFinishedByDay.get(date) ?? 0,
  }));

  const longestDay = daily.reduce((longest, day) => (day.focusMinutes > longest.focusMinutes ? day : longest), daily[0]);

  return { days, timezone, daily, priorities, longestDay };
}

export function analyticsRoutes(env: AppEnv): Router {
  const router = createTrackedRouter('/api/analytics');
  router.use(requireAuth(env));

  router.get(
    '/me',
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const query = WINDOW_SCHEMA.parse(req.query);
      const analytics = await buildWindowAnalytics({
        timezone: query.timezone ?? 'UTC',
        days: query.days ?? 7,
        focusSessionWhere: { userId },
        taskWhere: { assigneeId: userId },
      });
      res.json(analytics);
    })
  );

  router.get(
    '/project/:projectId',
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const role = await getProjectRole(userId, req.params.projectId);
      if (!role) throw new NotFoundError('Project not found.');

      const query = WINDOW_SCHEMA.parse(req.query);
      const analytics = await buildWindowAnalytics({
        timezone: query.timezone ?? 'UTC',
        days: query.days ?? 7,
        focusSessionWhere: { projectId: req.params.projectId },
        taskWhere: { projectId: req.params.projectId },
      });
      res.json(analytics);
    })
  );

  return router;
}
