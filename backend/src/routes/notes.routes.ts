import { Router } from 'express';
import { createTrackedRouter } from '@/lib/routeRegistry';
import { z } from 'zod';
import type { AppEnv } from '@/config/env';
import { asyncRoute, NotFoundError } from '@/lib/errors';
import { getProjectRole } from '@/lib/projectAccess';
import { prisma } from '@/lib/prisma';
import { strictObject } from '@/lib/validation';
import { asAuthed, requireAuth } from '@/middleware/auth';
import { validateBody } from '@/middleware/validate';

const PROJECT_SELECT = { select: { id: true, name: true, key: true } } as const;

const createNoteSchema = strictObject({
  title: z.string().trim().min(1).max(200),
  content: z.string().max(20000).optional(),
  color: z.string().trim().max(20).optional(),
  projectId: z.string().min(1).optional(),
  isPrivate: z.boolean().optional(),
});

const updateNoteSchema = strictObject({
  title: z.string().trim().min(1).max(200).optional(),
  content: z.string().max(20000).optional(),
  color: z.string().trim().max(20).optional(),
  isPinned: z.boolean().optional(),
  isStarred: z.boolean().optional(),
  isPrivate: z.boolean().optional(),
  tags: z.array(z.string().trim().max(40)).max(20).optional(),
});

/** Loads a note the caller may see: their own (always), or a non-private one shared in a project they belong to. */
async function loadVisibleNote(noteId: string, userId: string) {
  const note = await prisma.note.findFirst({
    where: {
      id: noteId,
      OR: [{ userId }, { isPrivate: false, project: { OR: [{ ownerId: userId }, { members: { some: { userId } } }] } }],
    },
    include: { project: PROJECT_SELECT },
  });
  if (!note) throw new NotFoundError('Note not found.');
  return note;
}

export function notesRoutes(env: AppEnv): Router {
  const router = createTrackedRouter('/api/notes');
  router.use(requireAuth(env));

  router.get(
    '/',
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const notes = await prisma.note.findMany({
        where: {
          OR: [{ userId }, { isPrivate: false, project: { OR: [{ ownerId: userId }, { members: { some: { userId } } }] } }],
        },
        include: { project: PROJECT_SELECT },
        orderBy: { createdAt: 'desc' },
      });
      res.json({ notes });
    })
  );

  router.post(
    '/',
    validateBody(createNoteSchema),
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const body = req.body as z.infer<typeof createNoteSchema>;

      if (body.projectId) {
        const role = await getProjectRole(userId, body.projectId);
        if (!role) throw new NotFoundError('Project not found.');
      }

      const note = await prisma.note.create({
        data: {
          title: body.title,
          content: body.content ?? '',
          color: body.color ?? '#FEF3C7',
          userId,
          projectId: body.projectId ?? null,
          isPrivate: body.isPrivate ?? true,
        },
        include: { project: PROJECT_SELECT },
      });
      res.status(201).json({ note });
    })
  );

  router.get(
    '/:noteId',
    asyncRoute(async (req, res) => {
      const note = await loadVisibleNote(req.params.noteId, asAuthed(req).user.id);
      res.json(note);
    })
  );

  router.patch(
    '/:noteId',
    validateBody(updateNoteSchema),
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const existing = await prisma.note.findFirst({ where: { id: req.params.noteId, userId } });
      if (!existing) throw new NotFoundError('Note not found.');

      const body = req.body as z.infer<typeof updateNoteSchema>;
      const note = await prisma.note.update({
        where: { id: existing.id },
        data: {
          title: body.title,
          content: body.content,
          color: body.color,
          isPinned: body.isPinned,
          isStarred: body.isStarred,
          isPrivate: body.isPrivate,
          tags: body.tags,
        },
        include: { project: PROJECT_SELECT },
      });
      res.json({ note, message: 'Note updated successfully' });
    })
  );

  router.delete(
    '/:noteId',
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const existing = await prisma.note.findFirst({ where: { id: req.params.noteId, userId } });
      if (!existing) throw new NotFoundError('Note not found.');
      await prisma.note.delete({ where: { id: existing.id } });
      res.json({ message: 'Note deleted successfully' });
    })
  );

  return router;
}
