import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '@/app';
import { loadEnv } from '@/config/env';
import { hashPassword, signToken } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const env = loadEnv();
const app = createApp(env);

async function makeUser(label: string, extra: Partial<{ isDemo: boolean; aiRequestCount: number }> = {}) {
  const user = await prisma.user.create({
    data: {
      email: `vitest-ai-${label}-${Date.now()}@example.com`,
      username: `vitest_ai_${label}_${Date.now()}`,
      firstName: label,
      lastName: 'Tester',
      password: await hashPassword('irrelevant-password-1'),
      ...extra,
    },
  });
  return { user, token: signToken({ userId: user.id }, env) };
}

const testUserIds: string[] = [];

afterAll(async () => {
  await prisma.project.deleteMany({ where: { ownerId: { in: testUserIds } } });
  await prisma.user.deleteMany({ where: { id: { in: testUserIds } } });
  await prisma.$disconnect();
});

describe('ai routes', () => {
  it('refuses every route with no login at all', async () => {
    const noAuth = await Promise.all([
      request(app).get('/api/ai/insights'),
      request(app).post('/api/ai/chat').send({ message: 'hi' }),
      request(app).post('/api/ai/suggest-tasks').send({}),
      request(app).post('/api/ai/analyze-task').send({ title: 'x' }),
    ]);
    for (const res of noAuth) expect(res.status).toBe(401);
  });

  it('insights never calls OpenAI and works with no API key configured', async () => {
    const user = await makeUser('insights');
    testUserIds.push(user.user.id);
    const res = await request(app).get('/api/ai/insights').set('Authorization', `Bearer ${user.token}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.insights)).toBe(true);
  });

  it('degrades gracefully to 503 instead of a crash when AI is unavailable (no OPENAI_API_KEY in this env)', async () => {
    const user = await makeUser('chat');
    testUserIds.push(user.user.id);
    const project = await prisma.project.create({ data: { name: 'Chat Project', key: 'CHT1', ownerId: user.user.id } });
    const res = await request(app)
      .post('/api/ai/chat')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ message: 'hello', projectId: project.id });
    expect(res.status).toBe(503);
    expect(res.body.error).toBe('AI_UNAVAILABLE');
    expect(res.body.message).toBe("The AI can't answer right now. Try again.");
  });

  it('a demo account is cut off after its lifetime cap of 5 requests', async () => {
    const user = await makeUser('demo', { isDemo: true, aiRequestCount: 5 });
    testUserIds.push(user.user.id);
    const res = await request(app).post('/api/ai/analyze-task').set('Authorization', `Bearer ${user.token}`).send({ title: 'Do something' });
    expect(res.status).toBe(429);
  });

  it('suggest-tasks for a project the caller has no access to is refused outright, not silently degraded', async () => {
    const stranger = await makeUser('suggestStranger');
    const owner = await makeUser('suggestOwner');
    testUserIds.push(stranger.user.id, owner.user.id);
    const project = await prisma.project.create({ data: { name: 'Secret Roadmap Name', key: 'AI1', ownerId: owner.user.id } });

    const res = await request(app)
      .post('/api/ai/suggest-tasks')
      .set('Authorization', `Bearer ${stranger.token}`)
      .send({ projectId: project.id });
    expect(res.status).toBe(404);
  });

  it('suggest-tasks degrades to the same 503, not a prepared list of suggestions, when AI is unavailable', async () => {
    const user = await makeUser('suggestDegrade');
    testUserIds.push(user.user.id);
    const project = await prisma.project.create({ data: { name: 'Suggest Project', key: 'SGT1', ownerId: user.user.id } });

    const res = await request(app)
      .post('/api/ai/suggest-tasks')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ projectId: project.id });
    expect(res.status).toBe(503);
    expect(res.body.error).toBe('AI_UNAVAILABLE');
    expect(res.body.message).toBe("The AI can't answer right now. Try again.");
    expect(res.body.suggestions).toBeUndefined();
  });

  it('analyze-task degrades to the same 503, not a made-up hour estimate, when AI is unavailable', async () => {
    const user = await makeUser('analyzeDegrade');
    testUserIds.push(user.user.id);
    const res = await request(app)
      .post('/api/ai/analyze-task')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ title: 'Analyze this task' });
    expect(res.status).toBe(503);
    expect(res.body.error).toBe('AI_UNAVAILABLE');
    expect(res.body.message).toBe("The AI can't answer right now. Try again.");
    expect(res.body.analysis).toBeUndefined();
    expect(res.body.aiUnavailable).toBeUndefined();
  });

  it('the public demo chat route works with no account and degrades to the same 503 when AI is unavailable', async () => {
    const res = await request(app)
      .post('/api/ai/demo/chat')
      .send({ message: 'hello', context: { projectName: 'Demo', people: ['Alex'], tasks: [] } });
    expect(res.status).toBe(503);
    expect(res.body.error).toBe('AI_UNAVAILABLE');
    expect(res.body.message).toBe("The AI can't answer right now. Try again.");
  });
});
