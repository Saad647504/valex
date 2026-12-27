import { Router } from 'express';
import { createTrackedRouter } from '@/lib/routeRegistry';
import type { Server as SocketIOServer } from 'socket.io';
import { z } from 'zod';
import { asyncRoute, ConflictError } from '@/lib/errors';
import { prisma } from '@/lib/prisma';
import { taskLabel } from '@/lib/taskLabel';
import { strictObject } from '@/lib/validation';
import { asAuthed, requireAuth } from '@/middleware/auth';
import { requireProjectRole } from '@/middleware/projectRole';
import { validateBody } from '@/middleware/validate';
import { emitToProject } from '@/realtime/socket';
import type { AppEnv } from '@/config/env';

const createProjectSchema = strictObject({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).optional(),
  key: z
    .string()
    .trim()
    .min(1)
    .max(10)
    .regex(/^[a-zA-Z0-9]+$/, 'A project key can only contain letters and numbers.'),
  color: z.string().trim().max(20).optional(),
});

const updateProjectSchema = strictObject({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  key: z
    .string()
    .trim()
    .min(1)
    .max(10)
    .regex(/^[a-zA-Z0-9]+$/)
    .optional(),
  color: z.string().trim().max(20).optional(),
});

const DEEP_INCLUDE = {
  owner: { select: { id: true, firstName: true, lastName: true, email: true, avatar: true } },
  members: { include: { user: { select: { id: true, firstName: true, lastName: true, email: true, avatar: true, role: true } } } },
  columns: {
    orderBy: { position: 'asc' as const },
    include: {
      tasks: {
        orderBy: { position: 'asc' as const },
        include: {
          assignee: { select: { id: true, firstName: true, lastName: true, avatar: true } },
          // Loaded here, with the rest of the board, instead of one
          // comments + one checklist request per task after the fact -
          // a project with 50 tasks used to cost 100+ extra round trips
          // just to open the board.
          comments: {
            orderBy: { createdAt: 'asc' as const },
            include: { author: { select: { id: true, firstName: true, lastName: true, avatar: true } } },
          },
          checklistItems: { orderBy: { position: 'asc' as const } },
          // Only COMPLETED sessions count toward a task's logged focus
          // time - one still running is reflected live by the active-
          // session restore in loadAll(), not by this historical total.
          focusSessions: { where: { status: 'COMPLETED' as const }, select: { actualDuration: true } },
        },
      },
    },
  },
};

// Every nested task's display label is derived fresh from its own
// project's current key, same as the dedicated task routes - never a
// value stored on the task itself, which could outlive a key change.
function withNestedTaskLabels<T extends { key: string; columns: { tasks: { number: number }[] }[] }>(project: T) {
  return {
    ...project,
    columns: project.columns.map((column) => ({
      ...column,
      tasks: column.tasks.map((task) => ({ ...task, key: taskLabel(project, task) })),
    })),
  };
}

export function projectsRoutes(env: AppEnv, io?: SocketIOServer): Router {
  const router = createTrackedRouter('/api/projects');
  router.use(requireAuth(env));

  router.get(
    '/',
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const projects = await prisma.project.findMany({
        where: { OR: [{ ownerId: userId }, { members: { some: { userId } } }] },
        include: DEEP_INCLUDE,
        orderBy: { createdAt: 'desc' },
      });
      res.json({ projects: projects.map(withNestedTaskLabels) });
    })
  );

  router.get(
    '/:projectId',
    requireProjectRole('VIEWER'),
    asyncRoute(async (req, res) => {
      const project = await prisma.project.findUniqueOrThrow({
        where: { id: req.params.projectId },
        include: DEEP_INCLUDE,
      });
      res.json({ project: withNestedTaskLabels(project) });
    })
  );

  router.post(
    '/',
    validateBody(createProjectSchema),
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const body = req.body as z.infer<typeof createProjectSchema>;
      const key = body.key.toUpperCase();

      const existing = await prisma.project.findUnique({ where: { ownerId_key: { ownerId: userId, key } } });
      if (existing) throw new ConflictError('You already have a project with that key.');

      const project = await prisma.project.create({
        data: {
          name: body.name,
          description: body.description,
          key,
          color: body.color,
          ownerId: userId,
          columns: {
            create: [
              { name: 'To Do', position: 1, color: '#64748B' },
              { name: 'In Progress', position: 2, color: '#F59E0B' },
              { name: 'Done', position: 3, color: '#10B981', isDefault: true },
            ],
          },
        },
        include: DEEP_INCLUDE,
      });
      res.status(201).json({ project: withNestedTaskLabels(project), message: 'Project created successfully' });
    })
  );

  router.put(
    '/:projectId',
    requireProjectRole('OWNER'),
    validateBody(updateProjectSchema),
    asyncRoute(async (req, res) => {
      const projectId = req.params.projectId;
      const userId = asAuthed(req).user.id;
      const body = req.body as z.infer<typeof updateProjectSchema>;

      if (body.key) {
        const key = body.key.toUpperCase();
        const existing = await prisma.project.findUnique({ where: { ownerId_key: { ownerId: userId, key } } });
        if (existing && existing.id !== projectId) throw new ConflictError('You already have a project with that key.');
      }

      const project = await prisma.project.update({
        where: { id: projectId },
        // undefined leaves a field untouched; null (allowed for description)
        // clears it - the old route's `...(description && {...})` spread
        // treated an empty string as "don't change it", so clearing a
        // description was impossible through that route.
        data: {
          name: body.name,
          description: body.description === undefined ? undefined : body.description,
          key: body.key ? body.key.toUpperCase() : undefined,
          color: body.color,
        },
        include: DEEP_INCLUDE,
      });
      const labeled = withNestedTaskLabels(project);
      emitToProject(io, projectId, 'project-updated', { project: labeled });
      res.json({ project: labeled, message: 'Project updated successfully' });
    })
  );

  router.delete(
    '/:projectId',
    requireProjectRole('OWNER'),
    asyncRoute(async (req, res) => {
      const projectId = req.params.projectId;
      await prisma.project.delete({ where: { id: projectId } });
      // Socket room membership outlives the row - still reaches everyone
      // who had this project open, owner included on another tab.
      emitToProject(io, projectId, 'project-deleted', { projectId });
      res.json({ message: 'Project deleted successfully' });
    })
  );

  router.get(
    '/:projectId/activity',
    requireProjectRole('VIEWER'),
    asyncRoute(async (req, res) => {
      const activities = await prisma.activity.findMany({
        where: { projectId: req.params.projectId },
        include: { actor: { select: { id: true, firstName: true, lastName: true, avatar: true } } },
        orderBy: { createdAt: 'desc' },
      });
      res.json({ activities });
    })
  );

  return router;
}
