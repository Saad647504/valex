import { afterAll, describe, expect, it } from 'vitest';
import jwt from 'jsonwebtoken';
import { loadEnv } from '@/config/env';
import { hashPassword, signToken } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { authenticateToken, SessionInvalidError } from '@/lib/session';

const env = loadEnv();
const testUserIds: string[] = [];

afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: { in: testUserIds } } });
  await prisma.$disconnect();
});

async function makeUser(label: string) {
  const user = await prisma.user.create({
    data: {
      email: `vitest-session-${label}-${Date.now()}@example.com`,
      username: `vitest_session_${label}_${Date.now()}`,
      firstName: label,
      lastName: 'Tester',
      password: await hashPassword('irrelevant-password-1'),
    },
  });
  testUserIds.push(user.id);
  return user;
}

describe('authenticateToken', () => {
  it('accepts a fresh, valid token for an active user', async () => {
    const user = await makeUser('ok');
    const token = signToken({ userId: user.id }, env);
    const { user: authed } = await authenticateToken(token, env);
    expect(authed.id).toBe(user.id);
  });

  it('rejects a garbage token', async () => {
    await expect(authenticateToken('not-a-real-token', env)).rejects.toBeInstanceOf(SessionInvalidError);
  });

  it('rejects a token for a deactivated user', async () => {
    const user = await makeUser('inactive');
    const token = signToken({ userId: user.id }, env);
    await prisma.user.update({ where: { id: user.id }, data: { isActive: false } });
    await expect(authenticateToken(token, env)).rejects.toBeInstanceOf(SessionInvalidError);
  });

  it('rejects a token for a deleted user', async () => {
    const user = await makeUser('deleted');
    const token = signToken({ userId: user.id }, env);
    await prisma.user.delete({ where: { id: user.id } });
    testUserIds.splice(testUserIds.indexOf(user.id), 1);
    await expect(authenticateToken(token, env)).rejects.toBeInstanceOf(SessionInvalidError);
  });

  it('rejects a token issued before the password was last changed', async () => {
    const user = await makeUser('stale');
    const token = jwt.sign({ userId: user.id, iat: Math.floor(Date.now() / 1000) - 10 }, env.jwtSecret, {
      expiresIn: env.jwtExpiresIn,
    } as jwt.SignOptions);
    await prisma.user.update({ where: { id: user.id }, data: { passwordChangedAt: new Date() } });
    await expect(authenticateToken(token, env)).rejects.toBeInstanceOf(SessionInvalidError);
  });
});
