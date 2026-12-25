import { afterAll, describe, expect, it } from 'vitest';
import { resolveCardPosition } from '@/lib/cardOrder';
import { hashPassword } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const testUserIds: string[] = [];

afterAll(async () => {
  await prisma.project.deleteMany({ where: { ownerId: { in: testUserIds } } });
  await prisma.user.deleteMany({ where: { id: { in: testUserIds } } });
  await prisma.$disconnect();
});

async function makeColumn(label: string) {
  const owner = await prisma.user.create({
    data: {
      email: `vitest-cardorder-${label}-${Date.now()}@example.com`,
      username: `vitest_cardorder_${label}_${Date.now()}`,
      firstName: label,
      lastName: 'Tester',
      password: await hashPassword('irrelevant-password-1'),
    },
  });
  testUserIds.push(owner.id);
  const project = await prisma.project.create({
    data: { name: `Card Order ${label}`, key: `CO${label.slice(0, 4).toUpperCase()}`, ownerId: owner.id, columns: { create: [{ name: 'To Do', position: 1 }] } },
    include: { columns: true },
  });
  return { ownerId: owner.id, projectId: project.id, columnId: project.columns[0].id };
}

async function makeTask(projectId: string, columnId: string, ownerId: string, position: number, n: number) {
  return prisma.task.create({
    data: { title: `Task ${n}`, key: `T-${n}`, number: n, position, projectId, columnId, creatorId: ownerId },
  });
}

describe('resolveCardPosition', () => {
  it('appends at the end when afterTaskId is undefined', async () => {
    const { projectId, columnId, ownerId } = await makeColumn('append');
    const a = await makeTask(projectId, columnId, ownerId, 1, 1);
    await makeTask(projectId, columnId, ownerId, 2, 2);

    const position = await prisma.$transaction((tx) => resolveCardPosition(tx, columnId, undefined));
    expect(position).toBeGreaterThan(2);
    expect(position).not.toBe(a.position);
  });

  it('inserts at the top when afterTaskId is null', async () => {
    const { projectId, columnId, ownerId } = await makeColumn('top');
    const a = await makeTask(projectId, columnId, ownerId, 5, 1);

    const position = await prisma.$transaction((tx) => resolveCardPosition(tx, columnId, null));
    expect(position).toBeLessThan(a.position);
  });

  it('inserts exactly between a task and its current successor', async () => {
    const { projectId, columnId, ownerId } = await makeColumn('between');
    const a = await makeTask(projectId, columnId, ownerId, 1, 1);
    const b = await makeTask(projectId, columnId, ownerId, 2, 2);

    const position = await prisma.$transaction((tx) => resolveCardPosition(tx, columnId, a.id));
    expect(position).toBeGreaterThan(a.position);
    expect(position).toBeLessThan(b.position);
  });

  it('falls back to the end if the anchor no longer exists in the column', async () => {
    const { projectId, columnId, ownerId } = await makeColumn('gone');
    const a = await makeTask(projectId, columnId, ownerId, 1, 1);

    const position = await prisma.$transaction((tx) => resolveCardPosition(tx, columnId, 'not-a-real-task-id'));
    expect(position).toBeGreaterThan(a.position);
  });

  it('renumbers the whole column once a gap gets too small to split further, and still lands in the right spot', async () => {
    const { projectId, columnId, ownerId } = await makeColumn('renumber');
    const a = await makeTask(projectId, columnId, ownerId, 1, 1);
    // Position b just a hair above a - the next midpoint split would
    // underflow float precision.
    const b = await makeTask(projectId, columnId, ownerId, 1 + 1e-9, 2);

    const position = await prisma.$transaction((tx) => resolveCardPosition(tx, columnId, a.id));

    const freshA = await prisma.task.findUniqueOrThrow({ where: { id: a.id } });
    const freshB = await prisma.task.findUniqueOrThrow({ where: { id: b.id } });
    expect(freshA.position).not.toBe(1);
    expect(position).toBeGreaterThan(freshA.position);
    expect(position).toBeLessThan(freshB.position);
  });

  it('two concurrent movers inserting after the same task never collide on the same position', async () => {
    // Mirrors how the route actually uses this: resolve, then write the
    // task's position, inside the one transaction - the advisory lock is
    // a transaction lock, so it only prevents a real collision once the
    // write is in the same transaction as the read. Each inserted task
    // then becomes the OTHER call's anchor's new successor, so the two
    // results can't land on the same value.
    const { projectId, columnId, ownerId } = await makeColumn('concurrent');
    const a = await makeTask(projectId, columnId, ownerId, 1, 1);
    await makeTask(projectId, columnId, ownerId, 2, 2);
    const x = await makeTask(projectId, columnId, ownerId, 1.5, 3);
    const y = await makeTask(projectId, columnId, ownerId, 1.5, 4);

    const [posX, posY] = await Promise.all([
      prisma.$transaction(async (tx) => {
        const position = await resolveCardPosition(tx, columnId, a.id, x.id);
        await tx.task.update({ where: { id: x.id }, data: { position } });
        return position;
      }),
      prisma.$transaction(async (tx) => {
        const position = await resolveCardPosition(tx, columnId, a.id, y.id);
        await tx.task.update({ where: { id: y.id }, data: { position } });
        return position;
      }),
    ]);
    expect(posX).not.toBe(posY);
  });
});
