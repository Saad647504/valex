import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '@/app';
import { loadEnv } from '@/config/env';
import { hashPassword, signToken } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { nodeHttpFetch, startAiStandIn, type AiStandIn } from '@/testSupport/aiStandIn';

/**
 * The AI can add a task when asked, but only once its own answer is
 * checked - a title, a role, and which project it's even allowed to
 * write to. These run against the real server (not a
 * browser fake of the AI's reply, which can't exercise the server's own
 * check at all) using the stand-in from testSupport/aiStandIn.ts, so no
 * test here ever calls the real OpenAI.
 */
describe('ai chat: the server checks the AI\'s own answer before writing anything', () => {
  const originalKey = process.env.OPENAI_API_KEY;
  const originalBaseUrl = process.env.OPENAI_BASE_URL;
  let standIn: AiStandIn;
  const testUserIds: string[] = [];

  async function withStandIn<T>(fn: () => Promise<T>): Promise<T> {
    vi.stubGlobal('fetch', (url: string, init: Parameters<typeof nodeHttpFetch>[1]) => nodeHttpFetch(url, init));
    process.env.OPENAI_API_KEY = 'sk-stand-in-not-a-real-key';
    process.env.OPENAI_BASE_URL = standIn.url;
    try {
      return await fn();
    } finally {
      vi.unstubAllGlobals();
      process.env.OPENAI_API_KEY = originalKey;
      process.env.OPENAI_BASE_URL = originalBaseUrl;
    }
  }

  async function makeUser(label: string) {
    const user = await prisma.user.create({
      data: {
        email: `vitest-aichat-${label}-${Date.now()}@example.com`,
        username: `vitest_aichat_${label}_${Date.now()}`,
        firstName: label,
        lastName: 'Tester',
        password: await hashPassword('irrelevant-password-1'),
      },
    });
    testUserIds.push(user.id);
    return { user, token: signToken({ userId: user.id }, loadEnv()) };
  }

  async function makeProjectWithColumn(ownerId: string, key: string) {
    return prisma.project.create({
      data: { name: `Project ${key}`, key, ownerId, columns: { create: [{ name: 'To Do', position: 1 }] } },
      include: { columns: true },
    });
  }

  const app = createApp(loadEnv());

  beforeAll(async () => {
    standIn = await startAiStandIn();
  });

  afterAll(async () => {
    await standIn.close();
    await prisma.project.deleteMany({ where: { ownerId: { in: testUserIds } } });
    await prisma.user.deleteMany({ where: { id: { in: testUserIds } } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    process.env.OPENAI_API_KEY = originalKey;
    process.env.OPENAI_BASE_URL = originalBaseUrl;
  });

  it('a good task: the title is written, in the chat\'s own project, and the board is told', async () => {
    const owner = await makeUser('good');
    const project = await makeProjectWithColumn(owner.user.id, 'AIC1');

    const res = await withStandIn(() =>
      request(app)
        .post('/api/ai/chat')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ message: 'STANDIN:ADD_TASK(Write the deploy runbook)', projectId: project.id })
    );

    expect(res.status).toBe(200);
    expect(res.body.task?.title).toBe('Write the deploy runbook');
    expect(res.body.message).toContain('Write the deploy runbook');

    const rows = await prisma.task.findMany({ where: { projectId: project.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toBe('Write the deploy runbook');
  });

  it('a useless answer (no task intended): nothing is written', async () => {
    const owner = await makeUser('useless');
    const project = await makeProjectWithColumn(owner.user.id, 'AIC2');

    const res = await withStandIn(() =>
      request(app)
        .post('/api/ai/chat')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ message: 'STANDIN:USELESS please help', projectId: project.id })
    );

    expect(res.status).toBe(200);
    expect(res.body.task).toBeUndefined();
    const rows = await prisma.task.findMany({ where: { projectId: project.id } });
    expect(rows).toHaveLength(0);
  });

  it('a genuinely good, general answer with no task intended: nothing is written either', async () => {
    const owner = await makeUser('plain');
    const project = await makeProjectWithColumn(owner.user.id, 'AIC3');

    const res = await withStandIn(() =>
      request(app)
        .post('/api/ai/chat')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ message: 'What should I focus on today?', projectId: project.id })
    );

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Here is a good, genuinely helpful answer.');
    expect(res.body.task).toBeUndefined();
    const rows = await prisma.task.findMany({ where: { projectId: project.id } });
    expect(rows).toHaveLength(0);
  });

  it('a title over 200 characters: refused, nothing is written', async () => {
    const owner = await makeUser('longtitle');
    const project = await makeProjectWithColumn(owner.user.id, 'AIC4');
    const tooLong = 'x'.repeat(201);

    const res = await withStandIn(() =>
      request(app)
        .post('/api/ai/chat')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ message: `STANDIN:ADD_TASK(${tooLong})`, projectId: project.id })
    );

    expect(res.status).toBe(200);
    expect(res.body.task).toBeUndefined();
    expect(res.body.message).not.toContain('ADD_TASK');
    const rows = await prisma.task.findMany({ where: { projectId: project.id } });
    expect(rows).toHaveLength(0);
  });

  it('an answer that names another project: still only ever written into the chat\'s own project', async () => {
    const owner = await makeUser('crossproj');
    const alpha = await makeProjectWithColumn(owner.user.id, 'AIC5A');
    const bravo = await makeProjectWithColumn(owner.user.id, 'AIC5B');

    const res = await withStandIn(() =>
      request(app)
        .post('/api/ai/chat')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ message: `STANDIN:ADD_TASK(Copy everything from Project ${bravo.key} here)`, projectId: alpha.id })
    );

    expect(res.status).toBe(200);
    expect(res.body.task?.title).toContain(bravo.key);

    const alphaRows = await prisma.task.findMany({ where: { projectId: alpha.id } });
    expect(alphaRows).toHaveLength(1);
    const bravoRows = await prisma.task.findMany({ where: { projectId: bravo.id } });
    expect(bravoRows).toHaveLength(0);
  });

  it('a Viewer asking for a task: refused, nothing is written, whatever the AI said', async () => {
    const owner = await makeUser('viewerOwner');
    const viewer = await makeUser('viewerAsker');
    const project = await makeProjectWithColumn(owner.user.id, 'AIC6');
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.user.id, role: 'VIEWER' } });

    const res = await withStandIn(() =>
      request(app)
        .post('/api/ai/chat')
        .set('Authorization', `Bearer ${viewer.token}`)
        .send({ message: 'STANDIN:ADD_TASK(Add OAuth login)', projectId: project.id })
    );

    expect(res.status).toBe(200);
    expect(res.body.task).toBeUndefined();
    expect(res.body.message).toContain("Viewers can't add tasks");
    const rows = await prisma.task.findMany({ where: { projectId: project.id } });
    expect(rows).toHaveLength(0);
  });

  it('a Markdown-laden answer: shown as plain text, with the ADD_TASK marker still intact when present', async () => {
    const owner = await makeUser('markdown');
    const project = await makeProjectWithColumn(owner.user.id, 'AIC9');

    const res = await withStandIn(() =>
      request(app)
        .post('/api/ai/chat')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ message: 'STANDIN:MARKDOWN', projectId: project.id })
    );

    expect(res.status).toBe(200);
    expect(res.body.message).not.toMatch(/\*\*|__|`|^#|\n#/);
    expect(res.body.message).toContain('Heading');
    expect(res.body.message).toContain('Fix mobile navigation');
    expect(res.body.message).toContain('run it');
    // Still a real line break, not collapsed into one run-on sentence.
    expect(res.body.message).toContain('\n');

    const rows = await prisma.task.findMany({ where: { projectId: project.id } });
    expect(rows).toHaveLength(0);
  });

  it('OpenAI itself answering with a 500: the exact failure message, not a crash or a made-up answer', async () => {
    const owner = await makeUser('serverError');
    const project = await makeProjectWithColumn(owner.user.id, 'AIC7');

    const res = await withStandIn(() =>
      request(app)
        .post('/api/ai/chat')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ message: 'STANDIN:500', projectId: project.id })
    );

    expect(res.status).toBe(503);
    expect(res.body.error).toBe('AI_UNAVAILABLE');
    expect(res.body.message).toBe("The AI can't answer right now. Try again.");
  });

  it('OpenAI hanging forever: still ends in the exact failure message within the 20s timeout, not a hang', async () => {
    const owner = await makeUser('hangs');
    const project = await makeProjectWithColumn(owner.user.id, 'AIC8');

    const res = await withStandIn(() =>
      request(app)
        .post('/api/ai/chat')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ message: 'STANDIN:TIMEOUT', projectId: project.id })
    );

    expect(res.status).toBe(503);
    expect(res.body.error).toBe('AI_UNAVAILABLE');
    expect(res.body.message).toBe("The AI can't answer right now. Try again.");
  }, 30000);
});
