import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '@/app';
import { loadEnv } from '@/config/env';
import { signToken } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

// registerLimiter is its own concern, covered by rateLimit.test.ts - this
// file calls /register enough times (including several per concurrency
// test) to trip its own 10-per-window budget, which would otherwise
// surface as unrelated 429s here.
vi.mock('@/middleware/rateLimit', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/middleware/rateLimit')>();
  return { ...actual, registerLimiter: () => (_req: unknown, _res: unknown, next: () => void) => next() };
});

const env = loadEnv();
const app = createApp(env);

const testEmail = `vitest-auth-${Date.now()}@example.com`;
const testPassword = 'correcthorsebattery';

afterAll(async () => {
  await prisma.user.deleteMany({ where: { email: { startsWith: 'vitest-auth-' } } });
  await prisma.$disconnect();
});

describe('POST /api/auth/register', () => {
  it('creates an account and returns a usable token', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: testEmail, password: testPassword, firstName: 'Vitest', lastName: 'User' });

    expect(res.status).toBe(201);
    expect(res.body.user.email).toBe(testEmail);
    expect(res.body.token).toBeTruthy();
  });

  it('rejects a field the schema does not know about', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: `vitest-auth-other-${Date.now()}@example.com`, password: testPassword, isAdmin: true });

    expect(res.status).toBe(400);
  });

  it('rejects a duplicate email with 409, not a crash', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: testEmail, password: testPassword });

    expect(res.status).toBe(409);
  });

  it('two different email domains sharing a local-part both get an account, with different auto-generated usernames', async () => {
    const localPart = `vitest-auth-shared-${Date.now()}`;
    const first = await request(app)
      .post('/api/auth/register')
      .send({ email: `${localPart}@gmail.com`, password: testPassword });
    const second = await request(app)
      .post('/api/auth/register')
      .send({ email: `${localPart}@outlook.com`, password: testPassword });

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(first.body.user.username).not.toBe(second.body.user.username);
  });

  it('several concurrent signups sharing a local-part across domains all succeed, never 500', async () => {
    const localPart = `vitest-auth-concurrent-${Date.now()}`;
    const domains = ['gmail.com', 'outlook.com', 'yahoo.com', 'proton.me'];
    const results = await Promise.all(
      domains.map((domain) =>
        request(app)
          .post('/api/auth/register')
          .send({ email: `${localPart}@${domain}`, password: testPassword })
      )
    );

    expect(results.every((r) => r.status === 201)).toBe(true);
    const usernames = results.map((r) => r.body.user.username);
    expect(new Set(usernames).size).toBe(usernames.length);
  });

  it('several concurrent signups for the literal same email: exactly one succeeds, the rest 409 instead of 500', async () => {
    const email = `vitest-auth-dupe-${Date.now()}@example.com`;
    const results = await Promise.all(
      Array.from({ length: 4 }, () => request(app).post('/api/auth/register').send({ email, password: testPassword }))
    );

    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(3);
  });

  it('refuses to register with a @system.internal email - reserved for the Deleted User placeholder', async () => {
    const email = `vitest-auth-reserved-${Date.now()}@system.internal`;
    const res = await request(app).post('/api/auth/register').send({ email, password: testPassword });
    expect(res.status).toBe(400);

    const created = await prisma.user.findUnique({ where: { email } });
    expect(created).toBeNull();
  });

  it('a username with a hyphen, like the placeholder\'s own, is rejected - the regex never accepted one anyway', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: `vitest-auth-hyphen-${Date.now()}@example.com`, username: 'deleted-user', password: testPassword });
    expect(res.status).toBe(400);
  });
});

describe('POST /api/auth/login', () => {
  it('issues a token that expires roughly 7 days from now, not never', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: testEmail, password: testPassword });
    expect(res.status).toBe(200);

    const decoded = jwt.decode(res.body.token as string) as { iat: number; exp: number };
    expect(decoded.exp).toBeDefined();
    const lifetimeDays = (decoded.exp - decoded.iat) / (60 * 60 * 24);
    expect(lifetimeDays).toBeCloseTo(7, 0);
  });

  it('gives the same error for a wrong password as for an unknown email, so neither confirms an account exists', async () => {
    const wrongPassword = await request(app).post('/api/auth/login').send({ email: testEmail, password: 'nope-nope-nope' });
    const unknownEmail = await request(app).post('/api/auth/login').send({ email: 'nobody-vitest@example.com', password: 'whatever123' });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body.error).toBe(unknownEmail.body.error);
  });

  it('still runs a real password comparison when the email does not exist, instead of short-circuiting instantly', async () => {
    const start = Date.now();
    const res = await request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', '203.0.113.201')
      .send({ email: 'nobody-timing-vitest@example.com', password: 'whatever123' });
    const elapsedMs = Date.now() - start;

    expect(res.status).toBe(401);
    // A real bcrypt compare at this app's cost factor takes on the order
    // of 100ms on typical hardware; an early return before ever reaching
    // verifyPassword() would come back in a few ms, revealing through
    // timing alone that the email has no account.
    expect(elapsedMs).toBeGreaterThan(30);
  });

  it('throttles repeated attempts instead of allowing unlimited guesses', async () => {
    const attempts = Array.from({ length: 15 }, () =>
      request(app).post('/api/auth/login').send({ email: testEmail, password: 'wrong-guess' })
    );
    const results = await Promise.all(attempts);
    expect(results.some((r) => r.status === 429)).toBe(true);
  });
});

describe('GET /api/auth/me', () => {
  let token: string;

  beforeAll(async () => {
    // Signed directly, not through POST /login - that endpoint is rate
    // limited and the login tests above already spend most of its budget.
    const user = await prisma.user.findUniqueOrThrow({ where: { email: testEmail } });
    token = signToken({ userId: user.id }, env);
  });

  it('requires a bearer token', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
  });

  it('returns the caller\'s own profile for a valid token', async () => {
    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.email).toBe(testEmail);
  });

  it('rejects a token issued before the password was changed', async () => {
    // A couple of seconds in the future so this can't land in the same
    // second as the token's (whole-second-precision) iat - that comparison
    // treats "same second" as unchanged, deliberately (see middleware/auth.ts).
    await prisma.user.update({
      where: { email: testEmail },
      data: { passwordChangedAt: new Date(Date.now() + 2000) },
    });
    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(401);
  });
});
