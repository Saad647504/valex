import { afterAll, describe, expect, it } from 'vitest';
import { hashPassword } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { nextTaskNumber } from '@/lib/taskNumber';

describe('nextTaskNumber', () => {
  let projectId: string;

  afterAll(async () => {
    await prisma.project.deleteMany({ where: { key: 'VITESTNUM' } });
    await prisma.user.deleteMany({ where: { email: 'vitest-tasknum@example.com' } });
  });

  it('hands out a distinct, gap-free number to every concurrent caller for the same project', async () => {
    const owner = await prisma.user.create({
      data: {
        email: 'vitest-tasknum@example.com',
        username: `vitest_tasknum_${Date.now()}`,
        firstName: 'Vitest',
        lastName: 'Counter',
        password: await hashPassword('irrelevant-password-1'),
      },
    });
    const project = await prisma.project.create({
      data: { name: 'Vitest Counter Project', key: 'VITESTNUM', ownerId: owner.id },
    });
    projectId = project.id;

    const concurrency = 25;
    const numbers = await Promise.all(Array.from({ length: concurrency }, () => nextTaskNumber(prisma, projectId)));

    expect(new Set(numbers).size).toBe(concurrency);
    expect([...numbers].sort((a, b) => a - b)).toEqual(Array.from({ length: concurrency }, (_, i) => i + 1));
  });
});
