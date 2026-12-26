import { Router } from 'express';
import { createTrackedRouter } from '@/lib/routeRegistry';
import { z } from 'zod';
import type { AppEnv } from '@/config/env';
import { asyncRoute, NotFoundError } from '@/lib/errors';
import { getProjectRole } from '@/lib/projectAccess';
import { prisma } from '@/lib/prisma';
import { sharedPersonIds } from '@/lib/sharedPeople';
import { strictObject } from '@/lib/validation';
import { asAuthed, requireAuth } from '@/middleware/auth';
import { validateBody } from '@/middleware/validate';

const searchSchema = strictObject({
  query: z.string().max(200),
  includeProjects: z.boolean().optional(),
  includeTasks: z.boolean().optional(),
  includeUsers: z.boolean().optional(),
  includeNotes: z.boolean().optional(),
});

const TASK_STATUSES = ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE', 'CANCELLED'] as const;
const TASK_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;

const searchTasksSchema = strictObject({
  projectId: z.string().min(1),
  filters: strictObject({
    query: z.string().max(200).optional(),
    status: z.array(z.enum(TASK_STATUSES)).optional(),
    priority: z.array(z.enum(TASK_PRIORITIES)).optional(),
  }).optional(),
  page: z.number().int().min(1).optional(),
  limit: z.number().int().min(1).max(100).optional(),
});

export function searchRoutes(env: AppEnv): Router {
  const router = createTrackedRouter('/api/search');
  router.use(requireAuth(env));

  router.post(
    '/',
    validateBody(searchSchema),
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const body = req.body as z.infer<typeof searchSchema>;
      const q = body.query.trim();
      if (q.length < 2) {
        res.json({ results: [] });
        return;
      }

      const myProjectsFilter = { OR: [{ ownerId: userId }, { members: { some: { userId } } }] };
      const results: Array<Record<string, unknown>> = [];

      if (body.includeTasks !== false) {
        const tasks = await prisma.task.findMany({
          where: {
            project: myProjectsFilter,
            OR: [{ title: { contains: q, mode: 'insensitive' } }, { description: { contains: q, mode: 'insensitive' } }],
          },
          include: { project: { select: { name: true } } },
          take: 10,
        });
        results.push(
          ...tasks.map((t) => ({ id: t.id, type: 'task', title: t.title, description: t.description ?? undefined, projectName: t.project.name }))
        );
      }

      if (body.includeProjects !== false) {
        const projects = await prisma.project.findMany({
          where: {
            AND: [
              myProjectsFilter,
              { OR: [{ name: { contains: q, mode: 'insensitive' } }, { description: { contains: q, mode: 'insensitive' } }] },
            ],
          },
          take: 10,
        });
        results.push(...projects.map((p) => ({ id: p.id, type: 'project', title: p.name, description: p.description ?? undefined })));
      }

      if (body.includeUsers !== false) {
        // Scoped to people who share a project with the caller - the old
        // route searched every active user in the system, the same gap
        // as GET /api/users/search.
        const scopedIds = await sharedPersonIds(userId);
        const users = scopedIds.length
          ? await prisma.user.findMany({
              where: {
                id: { in: scopedIds },
                isActive: true,
                OR: [
                  { username: { contains: q, mode: 'insensitive' } },
                  { firstName: { contains: q, mode: 'insensitive' } },
                  { lastName: { contains: q, mode: 'insensitive' } },
                  { email: { contains: q, mode: 'insensitive' } },
                ],
              },
              take: 10,
            })
          : [];
        results.push(...users.map((u) => ({ id: u.id, type: 'user', title: `${u.firstName} ${u.lastName}`, subtitle: u.email })));
      }

      if (body.includeNotes !== false) {
        const notes = await prisma.note.findMany({
          where: { userId, OR: [{ title: { contains: q, mode: 'insensitive' } }, { content: { contains: q, mode: 'insensitive' } }] },
          take: 10,
        });
        results.push(...notes.map((n) => ({ id: n.id, type: 'note', title: n.title, description: n.content.slice(0, 100) })));
      }

      res.json({ results });
    })
  );

  router.post(
    '/tasks',
    validateBody(searchTasksSchema),
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const body = req.body as z.infer<typeof searchTasksSchema>;
      const role = await getProjectRole(userId, body.projectId);
      if (!role) throw new NotFoundError('Project not found.');

      const filters = body.filters ?? {};
      const page = body.page ?? 1;
      const limit = body.limit ?? 20;
      const where = {
        projectId: body.projectId,
        ...(filters.query && {
          OR: [{ title: { contains: filters.query, mode: 'insensitive' as const } }, { description: { contains: filters.query, mode: 'insensitive' as const } }],
        }),
        ...(filters.status?.length && { status: { in: filters.status } }),
        ...(filters.priority?.length && { priority: { in: filters.priority } }),
      };

      const [tasks, totalCount, statusCounts, priorityCounts, assigneeCounts] = await Promise.all([
        prisma.task.findMany({
          where,
          include: {
            assignee: { select: { id: true, firstName: true, lastName: true } },
            column: { select: { name: true } },
            _count: { select: { comments: true } },
          },
          orderBy: { createdAt: 'desc' },
          skip: (page - 1) * limit,
          take: limit,
        }),
        prisma.task.count({ where }),
        prisma.task.groupBy({ by: ['status'], where: { projectId: body.projectId }, _count: true }),
        prisma.task.groupBy({ by: ['priority'], where: { projectId: body.projectId }, _count: true }),
        prisma.task.groupBy({ by: ['assigneeId'], where: { projectId: body.projectId, assigneeId: { not: null } }, _count: true }),
      ]);

      const assigneeUsers = assigneeCounts.length
        ? await prisma.user.findMany({
            where: { id: { in: assigneeCounts.map((a) => a.assigneeId).filter((id): id is string => id !== null) } },
            select: { id: true, firstName: true, lastName: true },
          })
        : [];

      res.json({
        tasks,
        totalCount,
        facets: {
          statuses: statusCounts.map((s) => ({ value: s.status, count: s._count })),
          priorities: priorityCounts.map((p) => ({ value: p.priority, count: p._count })),
          assignees: assigneeCounts.map((a) => {
            const u = assigneeUsers.find((x) => x.id === a.assigneeId);
            return { id: a.assigneeId, name: u ? `${u.firstName} ${u.lastName}` : 'Unknown', count: a._count };
          }),
        },
      });
    })
  );

  return router;
}
