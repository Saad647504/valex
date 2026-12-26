import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '@/app';
import { loadEnv } from '@/config/env';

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
