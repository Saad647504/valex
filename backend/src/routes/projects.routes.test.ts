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
      email: `vitest-projects-${label}-${Date.now()}@example.com`,
      username: `vitest_projects_${label}_${Date.now()}`,
      firstName: label,
      lastName: 'Tester',
      password: await hashPassword('irrelevant-password-1'),
    },
  });
  return { user, token: signToken({ userId: user.id }, env) };
}

afterAll(async () => {
  const testUsers = await prisma.user.findMany({
    where: { email: { startsWith: 'vitest-projects-' } },
    select: { id: true },
  });
  const testUserIds = testUsers.map((u) => u.id);
  await prisma.project.deleteMany({ where: { ownerId: { in: testUserIds } } });
  await prisma.user.deleteMany({ where: { id: { in: testUserIds } } });
  await prisma.$disconnect();
});

describe('projects routes', () => {
  it('lets two different owners use the same project key', async () => {
    const a = await makeUser('a');
    const b = await makeUser('b');

    const resA = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${a.token}`)
      .send({ name: 'Shared Key Project A', key: 'SAME' });
    const resB = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${b.token}`)
      .send({ name: 'Shared Key Project B', key: 'SAME' });

    expect(resA.status).toBe(201);
    expect(resB.status).toBe(201);
    expect(resA.body.project.key).toBe('SAME');
    expect(resB.body.project.key).toBe('SAME');
  });

  it('rejects the same owner reusing their own key', async () => {
    const owner = await makeUser('dup');
    await request(app).post('/api/projects').set('Authorization', `Bearer ${owner.token}`).send({ name: 'First', key: 'DUPE' });
    const second = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'Second', key: 'DUPE' });

    expect(second.status).toBe(409);
  });

  it('clears a description set to an empty string instead of silently ignoring it', async () => {
    const owner = await makeUser('clear');
    const created = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'Has A Description', key: 'DESCR', description: 'Something here' });

    const cleared = await request(app)
      .put(`/api/projects/${created.body.project.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ description: '' });

    expect(cleared.status).toBe(200);
    expect(cleared.body.project.description).toBe('');
  });

  it('404s a stranger instead of confirming the project exists', async () => {
    const owner = await makeUser('owner404');
    const stranger = await makeUser('stranger404');
    const created = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'Private Project', key: 'PRIV' });

    const res = await request(app)
      .get(`/api/projects/${created.body.project.id}`)
      .set('Authorization', `Bearer ${stranger.token}`);

    expect(res.status).toBe(404);
  });

  it('refuses a non-owner member trying to delete the project', async () => {
    const owner = await makeUser('ownerdel');
    const member = await makeUser('memberdel');
    const created = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'Member Cannot Delete', key: 'NODEL' });

    await prisma.projectMember.create({
      data: { userId: member.user.id, projectId: created.body.project.id, role: 'MEMBER' },
    });

    const res = await request(app)
      .delete(`/api/projects/${created.body.project.id}`)
      .set('Authorization', `Bearer ${member.token}`);

    expect(res.status).toBe(403);
  });

  it("lets a Viewer read the project's activity feed, most recent first, but 404s a stranger", async () => {
    const owner = await makeUser('ownerActivity');
    const viewer = await makeUser('viewerActivity');
    const stranger = await makeUser('strangerActivity');
    const created = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'Activity Feed Project', key: 'FEED' });
    const projectId = created.body.project.id as string;
    await prisma.projectMember.create({ data: { userId: viewer.user.id, projectId, role: 'VIEWER' } });

    const columnId = created.body.project.columns[0].id as string;
    const first = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'First tracked task', projectId, columnId });
    await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Second tracked task', projectId, columnId });

    const asViewer = await request(app).get(`/api/projects/${projectId}/activity`).set('Authorization', `Bearer ${viewer.token}`);
    expect(asViewer.status).toBe(200);
    expect(asViewer.body.activities.map((a: { description: string }) => a.description)).toEqual([
      'created "Second tracked task"',
      'created "First tracked task"',
    ]);
    expect(asViewer.body.activities[0].actor.id).toBe(owner.user.id);

    const asStranger = await request(app)
      .get(`/api/projects/${projectId}/activity`)
      .set('Authorization', `Bearer ${stranger.token}`);
    expect(asStranger.status).toBe(404);
  });
});
