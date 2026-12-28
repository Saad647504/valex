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
      email: `vitest-notif-${label}-${Date.now()}@example.com`,
      username: `vitest_notif_${label}_${Date.now()}`,
      firstName: label,
      lastName: 'Tester',
      password: await hashPassword('irrelevant-password-1'),
    },
  });
  return { user, token: signToken({ userId: user.id }, env) };
}

const testUserIds: string[] = [];

afterAll(async () => {
  await prisma.notification.deleteMany({ where: { userId: { in: testUserIds } } });
  await prisma.user.deleteMany({ where: { id: { in: testUserIds } } });
  await prisma.$disconnect();
});

describe('notifications routes', () => {
  it('refuses every route with no login at all', async () => {
    const noAuth = await Promise.all([
      request(app).get('/api/notifications'),
      request(app).put('/api/notifications/whatever/read'),
      request(app).put('/api/notifications/read-all'),
    ]);
    for (const res of noAuth) expect(res.status).toBe(401);
  });

  it("marking someone else's notification read is a silent no-op, not a 403 - it simply can't match their row", async () => {
    const owner = await makeUser('ownerMark');
    const other = await makeUser('otherMark');
    testUserIds.push(owner.user.id, other.user.id);
    const theirs = await prisma.notification.create({
      data: { userId: other.user.id, type: 'TASK_ASSIGNED', title: 'Theirs', message: 'theirs' },
    });

    const res = await request(app).put(`/api/notifications/${theirs.id}/read`).set('Authorization', `Bearer ${owner.token}`);
    expect(res.status).toBe(200);
    const stillUnread = await prisma.notification.findUniqueOrThrow({ where: { id: theirs.id } });
    expect(stillUnread.isRead).toBe(false);
  });

  it('only returns the caller\'s own notifications, and read-all only marks their own', async () => {
    const owner = await makeUser('ownerNotif');
    const other = await makeUser('otherNotif');
    testUserIds.push(owner.user.id, other.user.id);
    await prisma.notification.create({
      data: { userId: owner.user.id, type: 'TASK_ASSIGNED', title: 'Mine', message: 'mine' },
    });
    await prisma.notification.create({
      data: { userId: other.user.id, type: 'TASK_ASSIGNED', title: 'Theirs', message: 'theirs' },
    });

    const list = await request(app).get('/api/notifications').set('Authorization', `Bearer ${owner.token}`);
    expect(list.body.notifications).toHaveLength(1);
    expect(list.body.notifications[0].title).toBe('Mine');

    await request(app).put('/api/notifications/read-all').set('Authorization', `Bearer ${owner.token}`);
    const otherUnread = await prisma.notification.findFirst({ where: { userId: other.user.id } });
    expect(otherUnread?.isRead).toBe(false);
  });
});
