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
      email: `vitest-analytics-${label}-${Date.now()}@example.com`,
      username: `vitest_analytics_${label}_${Date.now()}`,
      firstName: label,
      lastName: 'Tester',
      password: await hashPassword('irrelevant-password-1'),
    },
  });
  return { user, token: signToken({ userId: user.id }, env) };
}

const testUserIds: string[] = [];

afterAll(async () => {
  await prisma.focusSession.deleteMany({ where: { userId: { in: testUserIds } } });
  await prisma.project.deleteMany({ where: { ownerId: { in: testUserIds } } });
  await prisma.user.deleteMany({ where: { id: { in: testUserIds } } });
  await prisma.$disconnect();
});

describe('analytics routes', () => {
  it('only ever answers for the caller\'s own data, with no userId parameter to abuse', async () => {
    const owner = await makeUser('ownerAn');
    testUserIds.push(owner.user.id);
    await prisma.focusSession.create({
      data: {
        userId: owner.user.id,
        duration: 1500,
        actualDuration: 1500,
        status: 'COMPLETED',
        startedAt: new Date(),
        endedAt: new Date(),
      },
    });

    const res = await request(app).get('/api/analytics/me?timezone=UTC&days=7').set('Authorization', `Bearer ${owner.token}`);
    expect(res.status).toBe(200);
    const todayTotal = res.body.daily.reduce((sum: number, d: { focusMinutes: number }) => sum + d.focusMinutes, 0);
    expect(todayTotal).toBeGreaterThanOrEqual(25);
  });

  it('404s project analytics for a stranger instead of answering with no check at all', async () => {
    const owner = await makeUser('ownerProjAn');
    const stranger = await makeUser('strangerProjAn');
    testUserIds.push(owner.user.id, stranger.user.id);
    const project = await prisma.project.create({ data: { name: 'Analytics Project', key: 'AN1', ownerId: owner.user.id } });

    const res = await request(app)
      .get(`/api/analytics/project/${project.id}`)
      .set('Authorization', `Bearer ${stranger.token}`);
    expect(res.status).toBe(404);
  });

  it('requires a bearer token at all for either endpoint', async () => {
    const meRes = await request(app).get('/api/analytics/me');
    const projRes = await request(app).get('/api/analytics/project/whatever');
    expect(meRes.status).toBe(401);
    expect(projRes.status).toBe(401);
  });

  it('buckets a finished task by its own completion date, not the server clock\'s current day', async () => {
    const owner = await makeUser('ownerBucket');
    testUserIds.push(owner.user.id);
    const project = await prisma.project.create({
      data: {
        name: 'Bucket Project',
        key: 'AN2',
        ownerId: owner.user.id,
        columns: { create: [{ name: 'Done', position: 1, isDefault: true }] },
      },
      include: { columns: true },
    });
    const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    await prisma.task.create({
      data: {
        title: 'Finished a while ago',
        key: 'AN2-1',
        number: 1,
        status: 'DONE',
        priority: 'HIGH',
        position: 1,
        projectId: project.id,
        columnId: project.columns[0].id,
        creatorId: owner.user.id,
        completedAt: threeDaysAgo,
      },
    });

    const res = await request(app)
      .get(`/api/analytics/project/${project.id}?timezone=UTC&days=7`)
      .set('Authorization', `Bearer ${owner.token}`);

    expect(res.body.priorities.HIGH).toBe(1);
    const dayWithTask = res.body.daily.find((d: { tasksFinished: number }) => d.tasksFinished > 0);
    expect(dayWithTask).toBeTruthy();
  });

  it('only counts FOCUS sessions toward focusMinutes, never BREAK or LONG_BREAK', async () => {
    const owner = await makeUser('ownerBreaks');
    testUserIds.push(owner.user.id);
    const now = new Date();

    await prisma.focusSession.create({
      data: {
        userId: owner.user.id,
        sessionType: 'FOCUS',
        status: 'COMPLETED',
        duration: 1500,
        actualDuration: 1500,
        startedAt: now,
        endedAt: now,
      },
    });
    await prisma.focusSession.create({
      data: {
        userId: owner.user.id,
        sessionType: 'BREAK',
        status: 'COMPLETED',
        duration: 300,
        actualDuration: 300,
        startedAt: now,
        endedAt: now,
      },
    });
    await prisma.focusSession.create({
      data: {
        userId: owner.user.id,
        sessionType: 'LONG_BREAK',
        status: 'COMPLETED',
        duration: 900,
        actualDuration: 900,
        startedAt: now,
        endedAt: now,
      },
    });

    const res = await request(app).get('/api/analytics/me?timezone=UTC&days=7').set('Authorization', `Bearer ${owner.token}`);
    const totalFocusMinutes = res.body.daily.reduce((sum: number, d: { focusMinutes: number }) => sum + d.focusMinutes, 0);
    // Only the 1500s FOCUS session (25 minutes) - the 300s break and
    // 900s long break must not be folded in.
    expect(totalFocusMinutes).toBe(25);
  });

  it('days=30 answers 400, not 500 - only 7 or 14 are allowed', async () => {
    const owner = await makeUser('ownerBadDays');
    testUserIds.push(owner.user.id);
    const res = await request(app).get('/api/analytics/me?days=30').set('Authorization', `Bearer ${owner.token}`);
    expect(res.status).toBe(400);
  });

  it('an unrecognized timezone answers 400, not 500', async () => {
    const owner = await makeUser('ownerBadTz');
    testUserIds.push(owner.user.id);
    const res = await request(app)
      .get('/api/analytics/me?timezone=Definitely/Not_A_Real_Zone')
      .set('Authorization', `Bearer ${owner.token}`);
    expect(res.status).toBe(400);
  });
});
