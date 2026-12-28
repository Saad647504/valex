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
      email: `vitest-notes-${label}-${Date.now()}@example.com`,
      username: `vitest_notes_${label}_${Date.now()}`,
      firstName: label,
      lastName: 'Tester',
      password: await hashPassword('irrelevant-password-1'),
    },
  });
  return { user, token: signToken({ userId: user.id }, env) };
}

const testUserIds: string[] = [];

afterAll(async () => {
  await prisma.project.deleteMany({ where: { ownerId: { in: testUserIds } } });
  await prisma.user.deleteMany({ where: { id: { in: testUserIds } } });
  await prisma.$disconnect();
});

describe('notes routes', () => {
  it('refuses to file a note under a project the caller cannot access', async () => {
    const owner = await makeUser('ownerNote');
    const stranger = await makeUser('strangerNote');
    testUserIds.push(owner.user.id, stranger.user.id);
    const project = await prisma.project.create({ data: { name: 'Private Project', key: 'NT1', ownerId: owner.user.id } });

    const res = await request(app)
      .post('/api/notes')
      .set('Authorization', `Bearer ${stranger.token}`)
      .send({ title: 'Sneaky note', projectId: project.id });

    expect(res.status).toBe(404);
  });

  it('defaults a new note to private and keeps it invisible to other project members', async () => {
    const owner = await makeUser('ownerPriv');
    const member = await makeUser('memberPriv');
    testUserIds.push(owner.user.id, member.user.id);
    const project = await prisma.project.create({ data: { name: 'Team Project', key: 'NT2', ownerId: owner.user.id } });
    await prisma.projectMember.create({ data: { userId: member.user.id, projectId: project.id, role: 'MEMBER' } });

    const created = await request(app)
      .post('/api/notes')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'My private note', projectId: project.id });
    expect(created.body.note.isPrivate).toBe(true);

    const memberList = await request(app).get('/api/notes').set('Authorization', `Bearer ${member.token}`);
    expect(memberList.body.notes.find((n: { id: string }) => n.id === created.body.note.id)).toBeUndefined();
  });

  it('shows a note shared (isPrivate: false) to the rest of the project', async () => {
    const owner = await makeUser('ownerShare');
    const member = await makeUser('memberShare');
    testUserIds.push(owner.user.id, member.user.id);
    const project = await prisma.project.create({ data: { name: 'Shared Project', key: 'NT3', ownerId: owner.user.id } });
    await prisma.projectMember.create({ data: { userId: member.user.id, projectId: project.id, role: 'MEMBER' } });

    const created = await request(app)
      .post('/api/notes')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Shared note', projectId: project.id, isPrivate: false });

    const memberList = await request(app).get('/api/notes').set('Authorization', `Bearer ${member.token}`);
    expect(memberList.body.notes.some((n: { id: string }) => n.id === created.body.note.id)).toBe(true);

    const strangerCheck = await (async () => {
      const stranger = await makeUser('strangerShare');
      testUserIds.push(stranger.user.id);
      return request(app).get(`/api/notes/${created.body.note.id}`).set('Authorization', `Bearer ${stranger.token}`);
    })();
    expect(strangerCheck.status).toBe(404);
  });

  it('only the author can edit or delete a note, even a shared one', async () => {
    const owner = await makeUser('ownerEdit');
    const member = await makeUser('memberEdit');
    testUserIds.push(owner.user.id, member.user.id);
    const project = await prisma.project.create({ data: { name: 'Edit Project', key: 'NT4', ownerId: owner.user.id } });
    await prisma.projectMember.create({ data: { userId: member.user.id, projectId: project.id, role: 'MEMBER' } });

    const created = await request(app)
      .post('/api/notes')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Shared note', projectId: project.id, isPrivate: false });

    const edit = await request(app)
      .patch(`/api/notes/${created.body.note.id}`)
      .set('Authorization', `Bearer ${member.token}`)
      .send({ title: 'Hijacked' });
    expect(edit.status).toBe(404);
  });
});
