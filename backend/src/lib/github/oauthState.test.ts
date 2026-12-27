import { afterAll, describe, expect, it } from 'vitest';
import { hashPassword } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { consumeOAuthState, consumeOAuthStateForCallback, createOAuthState, peekOAuthStateOwner } from './oauthState';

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

  it('two requests racing on the same token - only one ever gets it, never both', async () => {
    const user = await makeUser('race');
    const project = await makeProject(user.id, 'ST7');
    const token = await prisma.$transaction((tx) => createOAuthState(tx, user.id, project.id));

    // Each attempt runs in its own transaction, started together - the
    // conditional UPDATE's own row lock, not application code, is what
    // must keep these from both reading "not yet consumed" and both
    // succeeding (BUILD.md Phase 4 review point 5).
    const attempt = () => prisma.$transaction((tx) => consumeOAuthState(tx, token, user.id, project.id));
    const [first, second] = await Promise.all([attempt(), attempt()]);
    const succeeded = [first, second].filter((r) => r !== null);
    expect(succeeded).toHaveLength(1);
  });
});

describe('peekOAuthStateOwner / consumeOAuthStateForCallback', () => {
  it('peek reports the project without consuming - the same token can still be consumed afterward', async () => {
    const user = await makeUser('peek');
    const project = await makeProject(user.id, 'ST8');
    const token = await prisma.$transaction((tx) => createOAuthState(tx, user.id, project.id));

    const peeked = await prisma.$transaction((tx) => peekOAuthStateOwner(tx, token, user.id));
    expect(peeked).toEqual({ projectId: project.id });

    const consumed = await prisma.$transaction((tx) => consumeOAuthState(tx, token, user.id, project.id));
    expect(consumed).not.toBeNull();
  });

  it('peek reports null for a token that belongs to someone else, or that was never issued', async () => {
    const owner = await makeUser('peek-owner');
    const stranger = await makeUser('peek-stranger');
    const project = await makeProject(owner.id, 'ST9');
    const token = await prisma.$transaction((tx) => createOAuthState(tx, owner.id, project.id));

    expect(await prisma.$transaction((tx) => peekOAuthStateOwner(tx, token, stranger.id))).toBeNull();
    expect(await prisma.$transaction((tx) => peekOAuthStateOwner(tx, 'never-issued', owner.id))).toBeNull();
  });

  it('consumeOAuthStateForCallback learns the project from the token itself and consumes it once', async () => {
    const user = await makeUser('forcallback');
    const project = await makeProject(user.id, 'ST10');
    const token = await prisma.$transaction((tx) => createOAuthState(tx, user.id, project.id, ['one-option']));

    const consumed = await prisma.$transaction((tx) => consumeOAuthStateForCallback(tx, token, user.id));
    expect(consumed).toEqual({ projectId: project.id, options: ['one-option'] });

    const second = await prisma.$transaction((tx) => consumeOAuthStateForCallback(tx, token, user.id));
    expect(second).toBeNull();
  });

  it('consumeOAuthStateForCallback works just as well for a personal account-link token (projectId null)', async () => {
    const user = await makeUser('forcallback-personal');
    const token = await prisma.$transaction((tx) => createOAuthState(tx, user.id, null));

    const consumed = await prisma.$transaction((tx) => consumeOAuthStateForCallback(tx, token, user.id));
    expect(consumed).toEqual({ projectId: null, options: null });
  });
});
