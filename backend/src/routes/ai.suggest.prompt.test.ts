import { afterAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '@/app';
import { loadEnv } from '@/config/env';
import { hashPassword, signToken } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { callOpenAI } from '@/lib/openai';

const capturedPrompts: string[] = [];
vi.mock('@/lib/openai', async () => {
  const actual = await vi.importActual<typeof import('@/lib/openai')>('@/lib/openai');
  return {
    ...actual,
    callOpenAI: vi.fn(async (messages: Array<{ content: string }>) => {
      capturedPrompts.push(messages[messages.length - 1]?.content ?? '');
      return '1. A fallback-length suggestion for the mocked AI response here';
    }),
  };
});

const env = loadEnv();
const app = createApp(env);

async function makeUser(label: string) {
  const user = await prisma.user.create({
    data: {
      email: `vitest-aisuggest-${label}-${Date.now()}@example.com`,
      username: `vitest_aisuggest_${label}_${Date.now()}`,
      firstName: label,
      lastName: 'Tester',
      password: await hashPassword('irrelevant-password-1'),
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

describe('suggest-tasks prompt scoping', () => {
  it("never folds another project's name/description into the prompt for a caller with no access to it - refused outright, so OpenAI is never even called", async () => {
    const stranger = await makeUser('stranger');
    const owner = await makeUser('owner');
    testUserIds.push(stranger.user.id, owner.user.id);
    const project = await prisma.project.create({ data: { name: 'Secret Roadmap Name', key: 'AIP1', ownerId: owner.user.id } });
    const promptsBefore = capturedPrompts.length;

    const res = await request(app)
      .post('/api/ai/suggest-tasks')
      .set('Authorization', `Bearer ${stranger.token}`)
      .send({ projectId: project.id });

    expect(res.status).toBe(404);
    expect(capturedPrompts.length).toBe(promptsBefore);
  });

  it("does include the project's name for a caller who actually has access", async () => {
    const owner = await makeUser('realOwner');
    testUserIds.push(owner.user.id);
    const project = await prisma.project.create({ data: { name: 'Visible Roadmap Name', key: 'AIP2', ownerId: owner.user.id } });

    const res = await request(app)
      .post('/api/ai/suggest-tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ projectId: project.id });

    expect(res.status).toBe(200);
    const lastPrompt = capturedPrompts[capturedPrompts.length - 1] ?? '';
    expect(lastPrompt).toContain('Visible Roadmap Name');
  });

  it("never falls back to a canned, project-blind list when the AI's reply doesn't parse into anything usable - same 503 as if it were unreachable", async () => {
    const owner = await makeUser('suggestUnparseable');
    testUserIds.push(owner.user.id);
    const project = await prisma.project.create({ data: { name: 'Unparseable Project', key: 'AIP3', ownerId: owner.user.id } });

    // No numbered or dashed lines at all - every line gets filtered out,
    // same as a real reply that didn't come back as a list.
    vi.mocked(callOpenAI).mockImplementationOnce(async () => 'Sure thing happy to help with that');

    const res = await request(app)
      .post('/api/ai/suggest-tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ projectId: project.id });

    expect(res.status).toBe(503);
    expect(res.body.error).toBe('AI_UNAVAILABLE');
    expect(res.body.message).toBe("The AI can't answer right now. Try again.");
    expect(res.body.suggestions).toBeUndefined();
  });
});
