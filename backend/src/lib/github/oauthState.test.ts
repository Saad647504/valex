import { afterAll, describe, expect, it } from 'vitest';
import { hashPassword } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { consumeOAuthState, createOAuthState } from './oauthState';

const testUserIds: string[] = [];

afterAll(async () => {
  await prisma.project.deleteMany({ where: { ownerId: { in: testUserIds } } });
  await prisma.user.deleteMany({ where: { id: { in: testUserIds } } });
});

async function makeUser(label: string) {
  const user = await prisma.user.create({
    data: {
      email: `vitest-oauthstate-${label}-${Date.now()}-${Math.random()}@example.com`,
      username: `vitest_oauthstate_${label}_${Date.now()}_${Math.floor(Math.random() * 1e6)}`,
      firstName: label,
      lastName: 'Tester',
      password: await hashPassword('irrelevant-password-1'),
    },
  });
  testUserIds.push(user.id);
  return user;
}

// A one-time state's projectId is a real foreign key - must name an
// actual Project row, not a placeholder string.
async function makeProject(ownerId: string, key: string) {
  return prisma.project.create({ data: { name: `Project ${key}`, key, ownerId } });
}

describe('createOAuthState / consumeOAuthState', () => {
  it('consumes once, for the right person and project, carrying options through', async () => {
    const user = await makeUser('consume');
    const project = await makeProject(user.id, 'ST1');
    const token = await prisma.$transaction((tx) => createOAuthState(tx, user.id, project.id, { picked: true }));
    const consumed = await prisma.$transaction((tx) => consumeOAuthState(tx, token, user.id, project.id));
    expect(consumed?.options).toEqual({ picked: true });
  });

  it('refuses the same token a second time', async () => {
    const user = await makeUser('once');
    const project = await makeProject(user.id, 'ST2');
    const token = await prisma.$transaction((tx) => createOAuthState(tx, user.id, project.id));
    const first = await prisma.$transaction((tx) => consumeOAuthState(tx, token, user.id, project.id));
    expect(first).not.toBeNull();
    const second = await prisma.$transaction((tx) => consumeOAuthState(tx, token, user.id, project.id));
    expect(second).toBeNull();
  });

  it("refuses another person's token, even for the same project", async () => {
    const owner = await makeUser('owner-token');
    const stranger = await makeUser('stranger-token');
    const project = await makeProject(owner.id, 'ST3');
    const token = await prisma.$transaction((tx) => createOAuthState(tx, owner.id, project.id));
    const result = await prisma.$transaction((tx) => consumeOAuthState(tx, token, stranger.id, project.id));
    expect(result).toBeNull();
  });

  it('refuses a token minted for a different project', async () => {
    const user = await makeUser('wrongproject');
    const projectA = await makeProject(user.id, 'ST4A');
    const projectB = await makeProject(user.id, 'ST4B');
    const token = await prisma.$transaction((tx) => createOAuthState(tx, user.id, projectA.id));
    const result = await prisma.$transaction((tx) => consumeOAuthState(tx, token, user.id, projectB.id));
    expect(result).toBeNull();
  });

  it('refuses an expired token', async () => {
    const user = await makeUser('expired');
    const project = await makeProject(user.id, 'ST5');
    const token = await prisma.$transaction((tx) => createOAuthState(tx, user.id, project.id));
    await prisma.githubOAuthState.updateMany({ where: { userId: user.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const result = await prisma.$transaction((tx) => consumeOAuthState(tx, token, user.id, project.id));
    expect(result).toBeNull();
  });

  it('refuses an unknown token', async () => {
    const user = await makeUser('unknown');
    const project = await makeProject(user.id, 'ST6');
    const result = await prisma.$transaction((tx) => consumeOAuthState(tx, 'never-issued-token', user.id, project.id));
    expect(result).toBeNull();
  });

  it('supports a null project, for a personal account-link token', async () => {
    const user = await makeUser('personal');
    const token = await prisma.$transaction((tx) => createOAuthState(tx, user.id, null));
    const result = await prisma.$transaction((tx) => consumeOAuthState(tx, token, user.id, null));
    expect(result).not.toBeNull();
  });
});
