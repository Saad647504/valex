import { Router } from 'express';
import { createTrackedRouter } from '@/lib/routeRegistry';
import { z } from 'zod';
import type { AppEnv } from '@/config/env';
import { asyncRoute, TooManyRequestsError } from '@/lib/errors';
import { AiUnavailableError, callOpenAI, checkAiQuota } from '@/lib/openai';
import { getProjectRole } from '@/lib/projectAccess';
import { prisma } from '@/lib/prisma';
import { strictObject } from '@/lib/validation';
import { asAuthed, requireAuth } from '@/middleware/auth';
import { validateBody } from '@/middleware/validate';

const AI_UNAVAILABLE_RESPONSE = { error: 'AI_UNAVAILABLE', message: 'AI features are temporarily unavailable. Please try again later.' };

const chatSchema = strictObject({ message: z.string().trim().min(1).max(2000) });
const suggestTasksSchema = strictObject({ projectId: z.string().min(1).optional(), context: z.string().max(2000).optional() });
const analyzeTaskSchema = strictObject({ title: z.string().trim().min(1).max(200), description: z.string().max(5000).optional() });

async function requireAiQuota(userId: string): Promise<void> {
  const quota = await checkAiQuota(userId);
  if (!quota.allowed) {
    throw new TooManyRequestsError(quota.message ?? 'AI request limit reached.');
  }
}

export function aiRoutes(env: AppEnv): Router {
  const router = createTrackedRouter('/api/ai');
  router.use(requireAuth(env));

  router.get(
    '/insights',
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const tasks = await prisma.task.findMany({ where: { OR: [{ assigneeId: userId }, { creatorId: userId }] } });
      const completedTasks = tasks.filter((t) => t.status === 'DONE');
      const inProgressTasks = tasks.filter((t) => t.status === 'IN_PROGRESS');

      const insights: Array<{ type: string; message: string; action: string }> = [];
      if (tasks.length > 0) {
        const completionRate = Math.round((completedTasks.length / tasks.length) * 100);
        if (completionRate >= 80) {
          insights.push({ type: 'success', message: `Excellent! You've completed ${completionRate}% of your tasks - you're crushing your goals!`, action: 'keep_going' });
        } else if (completionRate >= 60) {
          insights.push({ type: 'success', message: `You've completed ${completionRate}% of your tasks - great progress!`, action: 'maintain_pace' });
        } else if (completionRate < 40) {
          insights.push({ type: 'warning', message: `You've completed ${completionRate}% of your tasks - consider focusing on fewer tasks to increase completion rate.`, action: 'focus_more' });
        }
        if (inProgressTasks.length > 5) {
          insights.push({ type: 'warning', message: `You have ${inProgressTasks.length} tasks in progress - consider focusing on fewer tasks at once.`, action: 'reduce_wip' });
        }
      } else {
        insights.push({ type: 'info', message: 'Welcome! Start by creating your first task to see personalized insights.', action: 'create_task' });
      }

      res.json({ insights });
    })
  );

  router.post(
    '/chat',
    validateBody(chatSchema),
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const body = req.body as z.infer<typeof chatSchema>;
      await requireAiQuota(userId);

      const user = await prisma.user.findUnique({ where: { id: userId }, select: { firstName: true } });
      const [tasks, projects] = await Promise.all([
        prisma.task.count({ where: { OR: [{ assigneeId: userId }, { creatorId: userId }] } }),
        prisma.project.count({ where: { OR: [{ ownerId: userId }, { members: { some: { userId } } }] } }),
      ]);

      try {
        const aiMessage = await callOpenAI(
          [
            {
              role: 'system',
              content: `You are a helpful AI assistant for a task management app called Valex. The user's name is ${user?.firstName ?? 'User'}. They have ${tasks} tasks and ${projects} projects. Be helpful, concise, and focus on productivity and task management. Keep responses under 150 words.`,
            },
            { role: 'user', content: body.message },
          ],
          { maxTokens: 150, temperature: 0.7 }
        );
        res.json({ message: aiMessage || 'Sorry, I could not process your request.', timestamp: new Date().toISOString() });
      } catch (err) {
        if (err instanceof AiUnavailableError) {
          res.status(503).json(AI_UNAVAILABLE_RESPONSE);
          return;
        }
        throw err;
      }
    })
  );

  router.post(
    '/suggest-tasks',
    validateBody(suggestTasksSchema),
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const body = req.body as z.infer<typeof suggestTasksSchema>;
      await requireAiQuota(userId);

      const tasks = await prisma.task.findMany({
        where: { OR: [{ assigneeId: userId }, { creatorId: userId }], ...(body.projectId && { projectId: body.projectId }) },
      });

      // Only pull another project's name/description into the prompt if
      // the caller actually has access to it - the old route read any
      // projectId with no ownership/membership check.
      const project =
        body.projectId && (await getProjectRole(userId, body.projectId))
          ? await prisma.project.findUnique({ where: { id: body.projectId }, select: { name: true, description: true } })
          : null;

      const taskContext = tasks.map((t) => `${t.title} (${t.status}) - ${t.description ?? 'No description'}`).join('\n');
      const prompt = `Based on the following project and tasks, suggest 5 specific, actionable tasks that would help move the project forward:

Project: ${project?.name ?? 'General tasks'}
Description: ${project?.description ?? 'No project description'}
Context: ${body.context ?? 'No additional context'}

Current tasks:
${taskContext || 'No existing tasks'}

Generate 5 task suggestions that are:
1. Specific and actionable
2. Relevant to the project context
3. Not duplicating existing tasks
4. Varied in scope (mix of quick wins and bigger items)

Format as a simple list.`;

      const fallbackSuggestions = [
        'Add password reset functionality',
        'Create project search and filtering',
        'Set up automated testing pipeline',
        'Implement real-time notifications',
        'Add task priority system',
      ];

      let aiResponse = '';
      try {
        aiResponse = await callOpenAI([{ role: 'user', content: prompt }], { maxTokens: 300, temperature: 0.8 });
      } catch (err) {
        if (!(err instanceof AiUnavailableError)) throw err;
        res.json({ suggestions: fallbackSuggestions, aiUnavailable: true });
        return;
      }

      const suggestions = aiResponse
        .split('\n')
        .filter((line) => line.trim() && (line.includes('.') || line.includes('-')))
        .map((line) => line.replace(/^\d+\.\s*|-\s*/, '').trim())
        .filter((suggestion) => suggestion.length > 10)
        .slice(0, 5);

      res.json({ suggestions: suggestions.length > 0 ? suggestions : fallbackSuggestions });
    })
  );

  router.post(
    '/analyze-task',
    validateBody(analyzeTaskSchema),
    asyncRoute(async (req, res) => {
      const userId = asAuthed(req).user.id;
      const body = req.body as z.infer<typeof analyzeTaskSchema>;
      await requireAiQuota(userId);

      const prompt = `Estimate how many hours a single developer would need to complete this task:

Title: ${body.title}
Description: ${body.description ?? 'No additional description'}

Reply with ONLY a number (hours, may be a decimal like 1.5), nothing else.`;

      let raw = '';
      try {
        raw = await callOpenAI([{ role: 'user', content: prompt }], { maxTokens: 10, temperature: 0.3 });
      } catch (err) {
        if (!(err instanceof AiUnavailableError)) throw err;
        res.json({ analysis: { estimatedHours: 1 }, aiUnavailable: true });
        return;
      }

      const match = /[\d.]+/.exec(raw);
      const estimatedHours = match ? Number.parseFloat(match[0]) : 1;
      res.json({ analysis: { estimatedHours: Number.isFinite(estimatedHours) ? estimatedHours : 1 } });
    })
  );

  return router;
}
