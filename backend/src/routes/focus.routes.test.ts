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
      email: `vitest-focus-${label}-${Date.now()}@example.com`,
      username: `vitest_focus_${label}_${Date.now()}`,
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
  await prisma.user.deleteMany({ where: { id: { in: testUserIds } } });
  await prisma.$disconnect();
});

describe('focus session routes', () => {
  it('does not save a session under 30 seconds', async () => {
    const owner = await makeUser('short');
    testUserIds.push(owner.user.id);

    const started = await request(app).post('/api/sessions/start').set('Authorization', `Bearer ${owner.token}`).send({ duration: 1500 });
    const id = started.body.session.id as string;

    const completed = await request(app).post(`/api/sessions/${id}/complete`).set('Authorization', `Bearer ${owner.token}`).send({});
    expect(completed.body.session).toBeNull();

    const row = await prisma.focusSession.findUnique({ where: { id } });
    expect(row).toBeNull();
  });

  it('refuses a client-supplied actualDuration outright rather than trusting it - duration always comes from the clock', async () => {
    const owner = await makeUser('clock');
    testUserIds.push(owner.user.id);

    const started = await request(app).post('/api/sessions/start').set('Authorization', `Bearer ${owner.token}`).send({ duration: 1500 });
    const id = started.body.session.id as string;
    // Backdate startedAt so a real 60s has clearly elapsed without the test sleeping.
    await prisma.focusSession.update({ where: { id }, data: { startedAt: new Date(Date.now() - 60_000) } });

    // A client claiming an hour should never be trusted - the route's
    // strict schema doesn't even have a field for it, so this is refused
    // outright rather than silently ignored.
    const rejected = await request(app)
      .post(`/api/sessions/${id}/complete`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ actualDuration: 3600 });
    expect(rejected.status).toBe(400);

    const completed = await request(app).post(`/api/sessions/${id}/complete`).set('Authorization', `Bearer ${owner.token}`).send({});
    expect(completed.body.session.actualDuration).toBeGreaterThanOrEqual(59);
    expect(completed.body.session.actualDuration).toBeLessThan(90);
  });

  it('excludes paused time from the saved duration', async () => {
    const owner = await makeUser('pause');
    testUserIds.push(owner.user.id);

    const started = await request(app).post('/api/sessions/start').set('Authorization', `Bearer ${owner.token}`).send({ duration: 1500 });
    const id = started.body.session.id as string;
    await prisma.focusSession.update({ where: { id }, data: { startedAt: new Date(Date.now() - 120_000) } });

    const paused = await request(app).post(`/api/sessions/${id}/pause`).set('Authorization', `Bearer ${owner.token}`);
    expect(paused.body.session.status).toBe('PAUSED');
    // Simulate having stayed paused for 60s by backdating pausedAt.
    await prisma.focusSession.update({ where: { id }, data: { pausedAt: new Date(Date.now() - 60_000) } });

    const resumed = await request(app).post(`/api/sessions/${id}/pause`).set('Authorization', `Bearer ${owner.token}`);
    expect(resumed.body.session.status).toBe('ACTIVE');
    expect(resumed.body.session.pausedMs).toBeGreaterThanOrEqual(59_000);

    const completed = await request(app).post(`/api/sessions/${id}/complete`).set('Authorization', `Bearer ${owner.token}`).send({});
    // 120s total minus ~60s paused leaves ~60s, not ~120s.
    expect(completed.body.session.actualDuration).toBeLessThan(90);
  });

  it('starting a new session ends a still-paused one, not just an active one', async () => {
    const owner = await makeUser('orphan');
    testUserIds.push(owner.user.id);

    const first = await request(app).post('/api/sessions/start').set('Authorization', `Bearer ${owner.token}`).send({ duration: 1500 });
    await request(app).post(`/api/sessions/${first.body.session.id}/pause`).set('Authorization', `Bearer ${owner.token}`);

    await request(app).post('/api/sessions/start').set('Authorization', `Bearer ${owner.token}`).send({ duration: 1500 });

    const firstRow = await prisma.focusSession.findUnique({ where: { id: first.body.session.id } });
    expect(firstRow?.status).toBe('INTERRUPTED');

    const active = await request(app).get('/api/sessions/active').set('Authorization', `Bearer ${owner.token}`);
    expect(active.body.session.id).not.toBe(first.body.session.id);
  });

  it('completing the same session twice only counts once', async () => {
    const owner = await makeUser('dup');
    testUserIds.push(owner.user.id);

    const started = await request(app).post('/api/sessions/start').set('Authorization', `Bearer ${owner.token}`).send({ duration: 1500 });
    const id = started.body.session.id as string;
    await prisma.focusSession.update({ where: { id }, data: { startedAt: new Date(Date.now() - 60_000) } });

    const first = await request(app).post(`/api/sessions/${id}/complete`).set('Authorization', `Bearer ${owner.token}`).send({});
    expect(first.status).toBe(200);
    const second = await request(app).post(`/api/sessions/${id}/complete`).set('Authorization', `Bearer ${owner.token}`).send({});
    expect(second.status).toBe(404);
  });
});
