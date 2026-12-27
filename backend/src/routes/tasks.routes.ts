import { Router } from 'express';
import { createTrackedRouter } from '@/lib/routeRegistry';
import type { Server as SocketIOServer } from 'socket.io';
import { z } from 'zod';
import type { AppEnv } from '@/config/env';
import { recordActivity } from '@/lib/activity';
import { resolveCardPosition } from '@/lib/cardOrder';
import { asyncRoute, BadRequestError, ForbiddenError, NotFoundError } from '@/lib/errors';
import { checkAiQuota, explainAssignmentChoice } from '@/lib/openai';
import { getProjectRole, roleAtLeast } from '@/lib/projectAccess';
import { prisma } from '@/lib/prisma';
import { withTaskLabel } from '@/lib/taskLabel';
import { nextTaskNumber } from '@/lib/taskNumber';
import { resolveTaskStatusChange } from '@/lib/taskStatus';
import { isoDateString, strictObject } from '@/lib/validation';
import { asAuthed, requireAuth } from '@/middleware/auth';
import { validateBody } from '@/middleware/validate';
import { emitToProject, emitToUser } from '@/realtime/socket';

const ASSIGNEE_SELECT = { id: true, firstName: true, lastName: true, email: true, avatar: true } as const;

const TASK_INCLUDE = {
  assignee: { select: ASSIGNEE_SELECT },
  creator: { select: ASSIGNEE_SELECT },
  project: { select: { id: true, name: true, key: true } },
  column: { select: { id: true, name: true } },
} as const;

// clientId: a short, opaque id the browser makes up for this one create
// and never reuses - never stored, just handed straight back in the HTTP
// response and in the live event, so whichever of those two reaches the
// creating tab first can match the other to the same local, optimistic
// task instead of guessing by position or by number (see serverstore.ts).
const clientId = z.string().trim().min(1).max(100).optional();

const createTaskSchema = strictObject({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(5000).optional(),
  projectId: z.string().min(1),
  columnId: z.string().min(1),
  assigneeId: z.string().min(1).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
  estimatedMinutes: z.number().int().min(0).max(100000).optional(),
  dueDate: isoDateString().nullable().optional(),
  clientId,
});

const updateTaskSchema = strictObject({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(5000).nullable().optional(),
  columnId: z.string().min(1).optional(),
  // Only meaningful alongside columnId (or on its own, to reorder within
  // the current column) - same semantics as moveTaskSchema's afterTaskId.
  afterTaskId: z.string().min(1).nullable().optional(),
  status: z.enum(['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE', 'CANCELLED']).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
  assigneeId: z.string().optional(),
  dueDate: isoDateString().nullable().optional(),
  estimatedMinutes: z.number().int().min(0).max(100000).nullable().optional(),
});

// afterTaskId: the task this one should land right after - omit to
// append at the end of the column, or send null for the very top. The
// server, not the client, turns that into an actual position (see
// lib/cardOrder.ts) so two people moving cards at once can't collide on
// the same value.
const moveTaskSchema = strictObject({
  columnId: z.string().min(1),
  afterTaskId: z.string().min(1).nullable().optional(),
});

const createCommentSchema = strictObject({
  content: z.string().trim().min(1).max(5000),
  clientId,
});

const createChecklistItemSchema = strictObject({
  text: z.string().trim().min(1).max(500),
  clientId,
});

// completed is explicit, not a toggle-with-no-body - the same pause/
// resume lesson from the focus session routes (a double click must not
// flip it back).
const updateChecklistItemSchema = strictObject({
  completed: z.boolean(),
});

/** Loads a task the caller may access (owner or member of its project), or throws 404. */
async function loadAccessibleTask(taskId: string, userId: string) {
  const task = await prisma.task.findFirst({
    where: { id: taskId, project: { OR: [{ ownerId: userId }, { members: { some: { userId } } }] } },
    include: { column: { select: { name: true } } },
  });
  if (!task) throw new NotFoundError('Task not found.');
  return task;
}

/** Viewers may read a project's tasks but never edit/move/delete them - the "on the server" half of that BUILD.md rule. */
async function requireTaskEditRole(userId: string, projectId: string): Promise<void> {
  const role = await getProjectRole(userId, projectId);
  if (!roleAtLeast(role, 'MEMBER')) throw new ForbiddenError('Viewers cannot edit tasks.');
}

/** Confirms a column actually belongs to the given project - the gap BUILD.md names explicitly. */
async function assertColumnInProject(columnId: string, projectId: string) {
  const column = await prisma.column.findFirst({ where: { id: columnId, projectId } });
  if (!column) throw new BadRequestError("That column doesn't belong to this task's project.");
  return column;
}

/** Confirms an assignee is actually a member (or the owner) of the project - the other half of that same gap. */
async function assertAssigneeInProject(assigneeId: string, projectId: string) {
  const role = await getProjectRole(assigneeId, projectId);
  if (!role) throw new BadRequestError("That person isn't a member of this project.");
  if (role === 'VIEWER') throw new BadRequestError('A Viewer cannot be assigned a task - they can only look.');
}

export function tasksRoutes(env: AppEnv, io?: SocketIOServer): Router {
  const router = createTrackedRouter('/api/tasks');
  router.use(requireAuth(env));

  router.get(
    '/',
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const tasks = await prisma.task.findMany({
        where: { project: { OR: [{ ownerId: userId }, { members: { some: { userId } } }] } },
        include: TASK_INCLUDE,
        orderBy: { createdAt: 'desc' },
      });
      res.json({ tasks: tasks.map(withTaskLabel) });
    })
  );

  router.post(
    '/',
    validateBody(createTaskSchema),
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const body = req.body as z.infer<typeof createTaskSchema>;

      const project = await prisma.project.findFirst({
        where: { id: body.projectId, OR: [{ ownerId: userId }, { members: { some: { userId } } }] },
      });
      if (!project) throw new NotFoundError('Project not found.');
      await requireTaskEditRole(userId, project.id);

      const column = await assertColumnInProject(body.columnId, project.id);
      if (body.assigneeId) await assertAssigneeInProject(body.assigneeId, project.id);

      // A task created straight into a "Done"-named column should start
      // out Done, not disagree with the column it's actually sitting in.
      const { status, completedAt } = resolveTaskStatusChange({ existingStatus: 'TODO', columnName: column.name });

      const task = await prisma.$transaction(async (tx) => {
        // Top of the column, not the end - the client places a task it
        // just created (its own, or echoed live from someone else's) at
        // the top of its column, so a reload has to agree or the card
        // jumps the moment the page is refreshed.
        const position = await resolveCardPosition(tx, body.columnId, null);
        const number = await nextTaskNumber(tx, project.id);
        const created = await tx.task.create({
          data: {
            title: body.title,
            description: body.description,
            number,
            status,
            completedAt,
            priority: body.priority ?? 'MEDIUM',
            position,
            projectId: project.id,
            columnId: body.columnId,
            assigneeId: body.assigneeId,
            creatorId: userId,
            estimatedMinutes: body.estimatedMinutes,
            dueDate: body.dueDate ? new Date(body.dueDate) : undefined,
          },
          include: TASK_INCLUDE,
        });
        await recordActivity(tx, {
          projectId: project.id,
          actorId: userId,
          type: 'TASK_CREATED',
          description: `created "${created.title}"`,
          taskId: created.id,
        });
        return created;
      });

      // Spread onto a plain object, not withTaskLabel itself - that
      // helper's shape is also used wherever a task is read back with no
      // clientId involved at all (GET /api/tasks, a project's own
      // payload), and it has nothing to do with labelling.
      const labeledTask = { ...withTaskLabel(task), clientId: body.clientId };
      emitToProject(io, project.id, 'task-created', { task: labeledTask });
      res.status(201).json({ task: labeledTask, message: 'Task created successfully' });
    })
  );

  router.patch(
    '/:id',
    validateBody(updateTaskSchema),
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const existing = await loadAccessibleTask(req.params.id, userId);
      await requireTaskEditRole(userId, existing.projectId);
      const body = req.body as z.infer<typeof updateTaskSchema>;

      const targetColumn = body.columnId ? await assertColumnInProject(body.columnId, existing.projectId) : existing.column;
      if (body.assigneeId) await assertAssigneeInProject(body.assigneeId, existing.projectId);

      // The column decides status, in this route exactly as much as
      // /move - a columnId that disagrees with an explicitly requested
      // status (or a requested status with no columnId to back it) is
      // rejected rather than left to silently pick one. But a PATCH that
      // touches neither must leave status alone entirely - re-deriving
      // it from the *current* column on every edit (a title change, say)
      // would silently turn a CANCELLED or IN_REVIEW task back into
      // whatever its column's name implies, since those two statuses
      // have no column-name equivalent of their own to re-derive.
      const changingColumnOrStatus = body.columnId !== undefined || body.status !== undefined;
      const { status, completedAt } = changingColumnOrStatus
        ? resolveTaskStatusChange({
            existingStatus: existing.status,
            columnName: targetColumn.name,
            requestedStatus: body.status,
          })
        : { status: undefined, completedAt: undefined };

      const targetColumnId = body.columnId ?? existing.columnId;
      const reordering = body.columnId !== undefined || body.afterTaskId !== undefined;

      const task = await prisma.$transaction(async (tx) => {
        const position = reordering ? await resolveCardPosition(tx, targetColumnId, body.afterTaskId, existing.id) : undefined;
        const updated = await tx.task.update({
          where: { id: existing.id },
          data: {
            title: body.title,
            description: body.description === undefined ? undefined : body.description,
            columnId: body.columnId,
            position,
            status,
            priority: body.priority,
            // Empty string means "unassign" from the edit form's "Unassigned" option.
            assigneeId: body.assigneeId === undefined ? undefined : body.assigneeId || null,
            dueDate: body.dueDate === undefined ? undefined : body.dueDate ? new Date(body.dueDate) : null,
            estimatedMinutes: body.estimatedMinutes,
            completedAt,
          },
          include: TASK_INCLUDE,
        });
        await recordActivity(tx, {
          projectId: updated.projectId,
          actorId: userId,
          type: 'TASK_UPDATED',
          description: `updated "${updated.title}"`,
          taskId: updated.id,
        });
        return updated;
      });

      const labeledTask = withTaskLabel(task);
      emitToProject(io, task.projectId, 'task-updated', { task: labeledTask });
      res.json({ task: labeledTask, message: 'Task updated successfully' });
    })
  );

  router.patch(
    '/:id/move',
    validateBody(moveTaskSchema),
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const existing = await loadAccessibleTask(req.params.id, userId);
      await requireTaskEditRole(userId, existing.projectId);
      const body = req.body as z.infer<typeof moveTaskSchema>;

      const targetColumn = await assertColumnInProject(body.columnId, existing.projectId);
      const { status, completedAt } = resolveTaskStatusChange({
        existingStatus: existing.status,
        columnName: targetColumn.name,
      });

      const task = await prisma.$transaction(async (tx) => {
        const position = await resolveCardPosition(tx, body.columnId, body.afterTaskId, existing.id);
        const moved = await tx.task.update({
          where: { id: existing.id },
          data: {
            columnId: body.columnId,
            position,
            status,
            completedAt,
          },
          include: TASK_INCLUDE,
        });
        await recordActivity(tx, {
          projectId: moved.projectId,
          actorId: userId,
          type: 'TASK_MOVED',
          description: `moved "${moved.title}" to ${targetColumn.name}`,
          taskId: moved.id,
          data: { fromColumn: existing.columnId, toColumn: body.columnId },
        });
        return moved;
      });

      const labeledTask = withTaskLabel(task);
      emitToProject(io, task.projectId, 'task-moved', { task: labeledTask, fromColumn: existing.columnId, toColumn: body.columnId });
      res.json({ task: labeledTask, message: 'Task moved successfully' });
    })
  );

  router.delete(
    '/:id',
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const existing = await loadAccessibleTask(req.params.id, userId);
      await requireTaskEditRole(userId, existing.projectId);
      await prisma.$transaction(async (tx) => {
        // Activity rows reference taskId without a foreign key (so a
        // deleted task's history survives it), so writing this first,
        // then deleting the task, is enough - nothing to cascade or order
        // around beyond staying in one transaction.
        await recordActivity(tx, {
          projectId: existing.projectId,
          actorId: userId,
          type: 'TASK_DELETED',
          description: `deleted "${existing.title}"`,
          taskId: existing.id,
        });
        await tx.task.delete({ where: { id: existing.id } });
      });
      emitToProject(io, existing.projectId, 'task-deleted', { taskId: existing.id });
      res.json({ message: 'Task deleted successfully' });
    })
  );

  router.post(
    '/:id/auto-assign',
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const existing = await loadAccessibleTask(req.params.id, userId);
      await requireTaskEditRole(userId, existing.projectId);
      const project = await prisma.project.findUniqueOrThrow({
        where: { id: existing.projectId },
        include: {
          owner: { select: { id: true, firstName: true } },
          members: { select: { userId: true, role: true, user: { select: { id: true, firstName: true } } } },
        },
      });

      // A Viewer can never actually work the task, so they're never a
      // candidate - the owner always is, since they aren't duplicated
      // as a ProjectMember row (same gap as the members list).
      const candidateIds = [project.ownerId, ...project.members.filter((m) => m.role !== 'VIEWER').map((m) => m.userId)];
      const workloads = await Promise.all(
        candidateIds.map(async (candidateId) => ({
          userId: candidateId,
          taskCount: await prisma.task.count({
            where: { assigneeId: candidateId, status: { in: ['TODO', 'IN_PROGRESS'] }, projectId: project.id },
          }),
        }))
      );
      const leastLoaded = workloads.reduce((min, current) => (current.taskCount < min.taskCount ? current : min));

      const task = await prisma.$transaction(async (tx) => {
        const updated = await tx.task.update({
          where: { id: existing.id },
          data: { assigneeId: leastLoaded.userId },
          include: TASK_INCLUDE,
        });
        await recordActivity(tx, {
          projectId: updated.projectId,
          actorId: userId,
          type: 'TASK_ASSIGNED',
          description: `auto-assigned "${updated.title}" to ${updated.assignee?.firstName ?? 'a team member'}`,
          taskId: updated.id,
        });
        return updated;
      });

      const labeledTask = withTaskLabel(task);
      emitToProject(io, task.projectId, 'task-updated', { task: labeledTask });

      if (task.assigneeId) {
        try {
          const notification = await prisma.notification.create({
            data: {
              userId: task.assigneeId,
              type: 'TASK_ASSIGNED',
              title: 'Task Assigned',
              message: `"${task.title}" was auto-assigned to you`,
              data: { taskId: task.id },
            },
          });
          emitToUser(io, task.assigneeId, 'notification-created', { notification });
        } catch (notifyError) {
          console.error('Failed to create auto-assign notification:', notifyError);
        }
      }

      // Who gets picked never depends on the AI - only this one-sentence
      // explanation does, and only when quota allows it; the plain
      // message is exactly as good a fallback as "AI unavailable" itself.
      const chosenName = task.assignee?.firstName ?? 'a team member';
      let message = `Task auto-assigned to ${chosenName}`;
      if ((await checkAiQuota(userId)).allowed) {
        const nameById = new Map(
          [project.owner, ...project.members.map((m) => m.user)].filter(Boolean).map((u) => [u!.id, `${u!.firstName}`])
        );
        const reason = await explainAssignmentChoice({
          chosenName,
          taskTitle: task.title,
          workloads: workloads.map((w) => ({ name: nameById.get(w.userId) ?? 'Someone', openTaskCount: w.taskCount })),
        });
        if (reason) message = reason;
      }

      res.json({ task: labeledTask, message });
    })
  );

  router.get(
    '/:taskId/comments',
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      await loadAccessibleTask(req.params.taskId, userId);
      const comments = await prisma.comment.findMany({
        where: { taskId: req.params.taskId },
        include: { author: { select: ASSIGNEE_SELECT } },
        orderBy: { createdAt: 'asc' },
      });
      res.json({ comments });
    })
  );

  router.post(
    '/:taskId/comments',
    validateBody(createCommentSchema),
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const task = await loadAccessibleTask(req.params.taskId, userId);
      await requireTaskEditRole(userId, task.projectId);
      const body = req.body as z.infer<typeof createCommentSchema>;

      const comment = await prisma.$transaction(async (tx) => {
        const created = await tx.comment.create({
          data: { content: body.content, taskId: task.id, authorId: userId },
          include: { author: { select: ASSIGNEE_SELECT } },
        });
        await recordActivity(tx, {
          projectId: task.projectId,
          actorId: userId,
          type: 'COMMENT_ADDED',
          description: `commented on "${task.title}"`,
          taskId: task.id,
        });
        return created;
      });
      const labeledComment = { ...comment, clientId: body.clientId };
      emitToProject(io, task.projectId, 'comment-added', { taskId: task.id, comment: labeledComment });
      res.status(201).json({ comment: labeledComment, message: 'Comment added' });
    })
  );

  router.get(
    '/:taskId/checklist',
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      await loadAccessibleTask(req.params.taskId, userId);
      const items = await prisma.checklistItem.findMany({
        where: { taskId: req.params.taskId },
        orderBy: { position: 'asc' },
      });
      res.json({ items });
    })
  );

  router.post(
    '/:taskId/checklist',
    validateBody(createChecklistItemSchema),
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const task = await loadAccessibleTask(req.params.taskId, userId);
      await requireTaskEditRole(userId, task.projectId);
      const body = req.body as z.infer<typeof createChecklistItemSchema>;

      const last = await prisma.checklistItem.findFirst({ where: { taskId: task.id }, orderBy: { position: 'desc' } });
      const item = await prisma.checklistItem.create({
        data: { text: body.text, taskId: task.id, position: (last?.position ?? 0) + 1 },
      });
      const labeledItem = { ...item, clientId: body.clientId };
      emitToProject(io, task.projectId, 'checklist-item-added', { taskId: task.id, item: labeledItem });
      res.status(201).json({ item: labeledItem, message: 'Checklist item added' });
    })
  );

  /** Loads a checklist item that actually belongs to the given (already access-checked) task, or throws 404. */
  async function loadChecklistItem(taskId: string, itemId: string) {
    const item = await prisma.checklistItem.findFirst({ where: { id: itemId, taskId } });
    if (!item) throw new NotFoundError('Checklist item not found.');
    return item;
  }

  router.patch(
    '/:taskId/checklist/:itemId',
    validateBody(updateChecklistItemSchema),
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const task = await loadAccessibleTask(req.params.taskId, userId);
      await requireTaskEditRole(userId, task.projectId);
      const existing = await loadChecklistItem(task.id, req.params.itemId);
      const body = req.body as z.infer<typeof updateChecklistItemSchema>;

      const item = await prisma.checklistItem.update({
        where: { id: existing.id },
        data: { completed: body.completed },
      });
      emitToProject(io, task.projectId, 'checklist-item-updated', { taskId: task.id, item });
      res.json({ item, message: 'Checklist item updated' });
    })
  );

  router.delete(
    '/:taskId/checklist/:itemId',
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const task = await loadAccessibleTask(req.params.taskId, userId);
      await requireTaskEditRole(userId, task.projectId);
      const existing = await loadChecklistItem(task.id, req.params.itemId);
      await prisma.checklistItem.delete({ where: { id: existing.id } });
      emitToProject(io, task.projectId, 'checklist-item-deleted', { taskId: task.id, itemId: existing.id });
      res.json({ message: 'Checklist item deleted' });
    })
  );

  return router;
}
