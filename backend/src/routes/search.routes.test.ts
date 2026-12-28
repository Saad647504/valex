import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '@/app';
import { loadEnv } from '@/config/env';
import { hashPassword, signToken } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const env = loadEnv();
const app = createApp(env);

async function makeUser(label: string) {
  const user = await prisma.user.create({
    data: {
      email: `vitest-search-${label}-${Date.now()}@example.com`,
      username: `vitest_search_${label}_${Date.now()}`,
      firstName: `Findme${label}`,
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

describe('search routes', () => {
  it('only surfaces people who share a project with the caller in results of type "user"', async () => {
    const searcher = await makeUser('searcher');
    const colleague = await makeUser('colleague');
    const outsider = await makeUser('outsider');
    testUserIds.push(searcher.user.id, colleague.user.id, outsider.user.id);
    const project = await prisma.project.create({ data: { name: 'Combined Search Project', key: 'SR1', ownerId: searcher.user.id } });
    await prisma.projectMember.create({ data: { userId: colleague.user.id, projectId: project.id, role: 'MEMBER' } });

    const res = await request(app).post('/api/search').set('Authorization', `Bearer ${searcher.token}`).send({ query: 'Findme' });
    const userResults = res.body.results.filter((r: { type: string }) => r.type === 'user');
    const ids = userResults.map((r: { id: string }) => r.id);
    expect(ids).toContain(colleague.user.id);
    expect(ids).not.toContain(outsider.user.id);
  });

  it('never returns a project the caller is not a member of in results of type "project"', async () => {
    const searcher = await makeUser('projSearcher');
    const stranger = await makeUser('projStranger');
    testUserIds.push(searcher.user.id, stranger.user.id);
    // Spreading { OR: [...membership] } then adding another OR key for the
    // text match overwrites the membership check entirely - this project
    // belongs to someone the searcher shares nothing with.
    const strangersProject = await prisma.project.create({
      data: { name: 'FindmeStrangerProject', key: 'SR3', ownerId: stranger.user.id },
    });

    const res = await request(app).post('/api/search').set('Authorization', `Bearer ${searcher.token}`).send({ query: 'Findme' });
    const projectResults = res.body.results.filter((r: { type: string }) => r.type === 'project');
    const ids = projectResults.map((r: { id: string }) => r.id);
    expect(ids).not.toContain(strangersProject.id);
  });

  it('refuses an unknown field instead of silently ignoring it', async () => {
    const searcher = await makeUser('strict');
    testUserIds.push(searcher.user.id);
    const res = await request(app)
      .post('/api/search')
      .set('Authorization', `Bearer ${searcher.token}`)
      .send({ query: 'Findme', includeEverything: true });
    expect(res.status).toBe(400);
  });

  it('/tasks 404s for a project the caller cannot access', async () => {
    const owner = await makeUser('taskOwner');
    const stranger = await makeUser('taskStranger');
    testUserIds.push(owner.user.id, stranger.user.id);
    const project = await prisma.project.create({ data: { name: 'Task Search Project', key: 'SR2', ownerId: owner.user.id } });

    const res = await request(app)
      .post('/api/search/tasks')
      .set('Authorization', `Bearer ${stranger.token}`)
      .send({ projectId: project.id });
    expect(res.status).toBe(404);
  });
});
