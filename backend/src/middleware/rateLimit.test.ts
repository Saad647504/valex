import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '@/app';
import { loadEnv } from '@/config/env';
import { hashPassword, signToken } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const env = loadEnv();

describe('rate limiting behind a reverse proxy', () => {
  it("does not let failed logins claiming one address exhaust the limit for a different claimed address (the real client IP must be trusted, not spoofable, and not collapsed to the proxy's own address)", async () => {
    const app = createApp(env);

    for (let i = 0; i < 10; i++) {
      const res = await request(app)
        .post('/api/auth/login')
        .set('X-Forwarded-For', '203.0.113.5')
        .send({ email: `nobody-rl-a-${i}@example.com`, password: 'wrong-password-1' });
      expect(res.status).toBe(401);
    }

    // IP A is now at its cap. A completely different claimed address must
    // still get a normal response, not 429 - if both land in the same
    // bucket, the real client IP isn't being trusted correctly.
    const otherAddress = await request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', '198.51.100.9')
      .send({ email: 'nobody-rl-b@example.com', password: 'wrong-password-1' });
    expect(otherAddress.status).toBe(401);

    // IP A itself is now over its cap.
    const sameAddressAgain = await request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', '203.0.113.5')
      .send({ email: 'nobody-rl-a-again@example.com', password: 'wrong-password-1' });
    expect(sameAddressAgain.status).toBe(429);
  });

  it('limits failed logins against one email address even when each attempt claims a different IP', async () => {
    const app = createApp(env);
    const targetEmail = `nobody-rl-email-target-${Date.now()}@example.com`;

    for (let i = 0; i < 10; i++) {
      const res = await request(app)
        .post('/api/auth/login')
        .set('X-Forwarded-For', `198.51.100.${i + 20}`)
        .send({ email: targetEmail, password: 'wrong-password-1' });
      expect(res.status).toBe(401);
    }

    const stillHammeringSameEmail = await request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', '198.51.100.99')
      .send({ email: targetEmail, password: 'wrong-password-1' });
    expect(stillHammeringSameEmail.status).toBe(429);

    // A different email, from one of the same claimed IPs, is unaffected.
    const differentEmail = await request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', '198.51.100.20')
      .send({ email: `nobody-rl-email-other-${Date.now()}@example.com`, password: 'wrong-password-1' });
    expect(differentEmail.status).toBe(401);
  });

  it('caps the demo AI route at 10 requests a day per address, independently of other addresses', async () => {
    const app = createApp(env);

    for (let i = 0; i < 10; i++) {
      const res = await request(app)
        .post('/api/ai/demo/chat')
        .set('X-Forwarded-For', '203.0.113.77')
        .send({ message: 'hello' });
      // No OPENAI_API_KEY in this env, so a request that gets past the
      // limiter degrades to 503 - the limiter itself is what's under test.
      expect(res.status).toBe(503);
    }

    const overCap = await request(app)
      .post('/api/ai/demo/chat')
      .set('X-Forwarded-For', '203.0.113.77')
      .send({ message: 'hello' });
    expect(overCap.status).toBe(429);

    const differentAddress = await request(app)
      .post('/api/ai/demo/chat')
      .set('X-Forwarded-For', '198.51.100.77')
      .send({ message: 'hello' });
    expect(differentAddress.status).toBe(503);
  });
});

describe('the invite/signup limits can be relaxed for test environments only', () => {
  const testUserIds: string[] = [];

  afterAll(async () => {
    await prisma.project.deleteMany({ where: { ownerId: { in: testUserIds } } });
    await prisma.user.deleteMany({ where: { id: { in: testUserIds } } });
  });

  async function makeOwnerWithProject(label: string) {
    const owner = await prisma.user.create({
      data: {
        email: `vitest-rl-${label}-${Date.now()}@example.com`,
        username: `vitest_rl_${label}_${Date.now()}`,
        firstName: label,
        lastName: 'Owner',
        password: await hashPassword('irrelevant-password-1'),
      },
    });
    testUserIds.push(owner.id);
    const project = await prisma.project.create({
      data: { name: `RL ${label}`, key: `RL${Date.now().toString(36).toUpperCase().slice(-6)}`, ownerId: owner.id },
    });
    return { token: signToken({ userId: owner.id }, env), project };
  }

  async function sendInvite(app: ReturnType<typeof createApp>, token: string, projectId: string, label: string, i: number) {
    return request(app)
      .post('/api/team/invite')
      .set('Authorization', `Bearer ${token}`)
      .send({ email: `rl-${label}-${i}-${Date.now()}@example.com`, projectId });
  }

  it('with no override at all, the real invite limit of 20 per window still applies', async () => {
    // .env.local-dev sets RELAXED_TEST_RATE_LIMITS=1 for this whole test
    // suite's own convenience - this test's job is to still prove the
    // real, un-relaxed path works, so it builds its own env with the
    // variable explicitly absent rather than trusting the ambient one.
    const strictEnv = loadEnv({ ...process.env, RELAXED_TEST_RATE_LIMITS: undefined });
    expect(strictEnv.relaxedTestRateLimits).toBe(false);
    const app = createApp(strictEnv);
    const { token, project } = await makeOwnerWithProject('baseline');

    for (let i = 0; i < 20; i++) {
      const res = await sendInvite(app, token, project.id, 'baseline', i);
      expect(res.status).toBe(201);
    }
    const overCap = await sendInvite(app, token, project.id, 'baseline', 20);
    expect(overCap.status).toBe(429);
  });

  it('RELAXED_TEST_RATE_LIMITS=1 outside production raises the invite limit well past 20', async () => {
    const relaxedEnv = loadEnv({ ...process.env, NODE_ENV: 'test', RELAXED_TEST_RATE_LIMITS: '1' });
    expect(relaxedEnv.relaxedTestRateLimits).toBe(true);
    const app = createApp(relaxedEnv);
    const { token, project } = await makeOwnerWithProject('relaxed');

    // Comfortably past the real cap of 20 - proves the limit was actually
    // raised, not just given a little slack.
    for (let i = 0; i < 25; i++) {
      const res = await sendInvite(app, token, project.id, 'relaxed', i);
      expect(res.status).toBe(201);
    }
  });

  it('the same variable is silently ignored once NODE_ENV is production - the real limit of 20 still applies', async () => {
    const prodEnv = loadEnv({ ...process.env, NODE_ENV: 'production', RELAXED_TEST_RATE_LIMITS: '1' });
    expect(prodEnv.relaxedTestRateLimits).toBe(false);
    const app = createApp(prodEnv);
    const { token, project } = await makeOwnerWithProject('prod');

    for (let i = 0; i < 20; i++) {
      const res = await sendInvite(app, token, project.id, 'prod', i);
      expect(res.status).toBe(201);
    }
    const overCap = await sendInvite(app, token, project.id, 'prod', 20);
    expect(overCap.status).toBe(429);
  });
});
