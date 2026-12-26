import { Router } from 'express';
import { createTrackedRouter } from '@/lib/routeRegistry';
import { z } from 'zod';
import type { AppEnv } from '@/config/env';
import { elapsedActiveSeconds, MIN_SAVED_SESSION_SECONDS } from '@/lib/focusSession';
import { asyncRoute, BadRequestError, NotFoundError } from '@/lib/errors';
import { getProjectRole } from '@/lib/projectAccess';
import { prisma } from '@/lib/prisma';
import { strictObject } from '@/lib/validation';
import { asAuthed, requireAuth } from '@/middleware/auth';
import { validateBody } from '@/middleware/validate';

const SESSION_INCLUDE = {
  project: { select: { id: true, name: true, key: true } },
  task: { select: { id: true, title: true, number: true } },
} as const;

const startSchema = strictObject({
  duration: z.number().int().min(1).max(24 * 60 * 60),
  projectId: z.string().min(1).optional(),
  taskId: z.string().min(1).optional(),
  sessionType: z.enum(['FOCUS', 'BREAK', 'LONG_BREAK']).optional(),
});

const completeSchema = strictObject({
  notes: z.string().max(2000).optional(),
});

export function focusRoutes(env: AppEnv): Router {
  const router = createTrackedRouter('/api/sessions');
  router.use(requireAuth(env));

  router.get(
    '/active',
    asyncRoute(async (req, res) => {
      const session = await prisma.focusSession.findFirst({
        where: { userId: asAuthed(req).user.id, status: { in: ['ACTIVE', 'PAUSED'] } },
        include: SESSION_INCLUDE,
      });
      res.json({ session });
    })
  );

  router.post(
    '/start',
    validateBody(startSchema),
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const body = req.body as z.infer<typeof startSchema>;

      // Both the project and (if given) the task get folded into the
      // response (project name, task title) - never accept one the
      // caller has no access to, or a task that doesn't actually belong
      // to that project.
      if (body.projectId && !(await getProjectRole(userId, body.projectId))) {
        throw new BadRequestError("That project doesn't exist or you don't have access to it.");
      }
      if (body.taskId) {
        const task = await prisma.task.findUnique({ where: { id: body.taskId }, select: { projectId: true } });
        if (!task || task.projectId !== body.projectId) {
          throw new BadRequestError("That task doesn't belong to the given project.");
        }
      }

      // One running session per person, enforced by a partial unique
      // index (focus_sessions_one_live_per_user) - not just this
      // check-then-create, which several simultaneous requests could
      // all pass before any of them commits. Rather than let them race
      // and retry the loser around the unique violation (which only
      // has so many retries to spend before genuinely heavy concurrency
      // exhausts them and starts 500ing), an advisory lock scoped to
      // this userId serializes every concurrent /start for the same
      // person: each one fully interrupts-then-creates in turn, so
      // there's never a collision to retry around, and all of them
      // succeed. Different users hash to (almost certainly) different
      // lock keys, so this never serializes across people.
      const session = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}))`;
        await tx.focusSession.updateMany({
          where: { userId, status: { in: ['ACTIVE', 'PAUSED'] } },
          data: { status: 'INTERRUPTED', endedAt: new Date() },
        });
        return tx.focusSession.create({
          data: {
            userId,
            projectId: body.projectId,
            taskId: body.taskId,
            duration: body.duration,
            sessionType: body.sessionType ?? 'FOCUS',
            status: 'ACTIVE',
            startedAt: new Date(),
          },
          include: SESSION_INCLUDE,
        });
      });
      res.status(201).json({ session, message: 'Focus session started' });
    })
  );

  // Pause and resume are separate actions, not one toggle - a toggle
  // means sending the same request twice (a double click, a retried
  // request after a lost response) flips it back, silently resuming a
  // session the person meant to leave paused. Both are idempotent: the
  // "wrong direction" case (pausing an already-paused session, or
  // resuming an already-active one) is a no-op, not an error.
  router.post(
    '/:id/pause',
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const session = await prisma.focusSession.findFirst({
        where: { id: req.params.id, userId, status: { in: ['ACTIVE', 'PAUSED'] } },
      });
      if (!session) throw new NotFoundError('Session not found.');

      const updated =
        session.status === 'ACTIVE'
          ? await prisma.focusSession.update({ where: { id: session.id }, data: { status: 'PAUSED', pausedAt: new Date() } })
          : session;

      res.json({ session: updated, message: `Session ${updated.status.toLowerCase()}` });
    })
  );

  router.post(
    '/:id/resume',
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const session = await prisma.focusSession.findFirst({
        where: { id: req.params.id, userId, status: { in: ['ACTIVE', 'PAUSED'] } },
      });
      if (!session) throw new NotFoundError('Session not found.');

      const now = new Date();
      const updated =
        session.status === 'PAUSED'
          ? await prisma.focusSession.update({
              where: { id: session.id },
              data: {
                status: 'ACTIVE',
                pausedAt: null,
                pausedMs: session.pausedAt ? session.pausedMs + (now.getTime() - session.pausedAt.getTime()) : session.pausedMs,
              },
            })
          : session;

      res.json({ session: updated, message: `Session ${updated.status.toLowerCase()}` });
    })
  );

  router.post(
    '/:id/complete',
    validateBody(completeSchema),
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const body = req.body as z.infer<typeof completeSchema>;
      const session = await prisma.focusSession.findFirst({
        where: { id: req.params.id, userId, status: { in: ['ACTIVE', 'PAUSED'] } },
      });

      if (!session) {
        // Not still running - either this id never belonged to this
        // person, or it was already completed. Finishing the same
        // session twice (a retried request, a double click) must return
        // the same saved result, not 404 just because there's nothing
        // left to complete the second time.
        const alreadyCompleted = await prisma.focusSession.findFirst({
          where: { id: req.params.id, userId, status: 'COMPLETED' },
          include: SESSION_INCLUDE,
        });
        if (alreadyCompleted) {
          res.json({ session: alreadyCompleted, message: 'Session completed successfully' });
          return;
        }
        throw new NotFoundError('Active session not found.');
      }

      const now = new Date();
      // Never more than what was planned - a session left running (or
      // never paused) well past its own duration shouldn't save more
      // time than it was ever meant to run.
      const actualDuration = Math.min(elapsedActiveSeconds(session, now), session.duration);

      if (actualDuration < MIN_SAVED_SESSION_SECONDS) {
        // Not saved at all - too short to mean anything, and keeping a
        // sub-30-second row around would double-count time in any stats
        // built from "every row with an end date."
        await prisma.focusSession.delete({ where: { id: session.id } });
        res.json({ session: null, message: 'Session was too short to save.' });
        return;
      }

      const updated = await prisma.focusSession.update({
        where: { id: session.id },
        data: { status: 'COMPLETED', endedAt: now, actualDuration, notes: body.notes },
        include: SESSION_INCLUDE,
      });
      res.json({ session: updated, message: 'Session completed successfully' });
    })
  );

  return router;
}
