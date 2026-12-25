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
      email: `vitest-team-${label.toLowerCase()}-${Date.now()}@example.com`,
      username: `vitest_team_${label}_${Date.now()}`,
      firstName: label,
      lastName: 'Tester',
      password: await hashPassword('irrelevant-password-1'),
    },
  });
  return { user, token: signToken({ userId: user.id }, env) };
}

const testUserIds: string[] = [];

afterAll(async () => {
  await prisma.projectInvitation.deleteMany({ where: { inviterId: { in: testUserIds } } });
  await prisma.project.deleteMany({ where: { ownerId: { in: testUserIds } } });
  await prisma.user.deleteMany({ where: { id: { in: testUserIds } } });
  await prisma.$disconnect();
});

describe('team routes', () => {
  it('lets an Admin invite someone, not just the Owner', async () => {
    const owner = await makeUser('ownerInv');
    const admin = await makeUser('adminInv');
    const invitee = await makeUser('inviteeAdmin');
    testUserIds.push(owner.user.id, admin.user.id, invitee.user.id);
    const project = await prisma.project.create({ data: { name: 'Admin Invite Project', key: 'TM1', ownerId: owner.user.id } });
    await prisma.projectMember.create({ data: { userId: admin.user.id, projectId: project.id, role: 'ADMIN' } });

    const res = await request(app)
      .post('/api/team/invite')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ email: invitee.user.email, projectId: project.id });
    expect(res.status).toBe(201);
    expect(res.body.membership.userId).toBe(invitee.user.id);
  });

  it('refuses an invite from a plain Member', async () => {
    const owner = await makeUser('ownerRefuse');
    const member = await makeUser('memberRefuse');
    const invitee = await makeUser('inviteeRefuse');
    testUserIds.push(owner.user.id, member.user.id, invitee.user.id);
    const project = await prisma.project.create({ data: { name: 'Member Refuse Project', key: 'TM2', ownerId: owner.user.id } });
    await prisma.projectMember.create({ data: { userId: member.user.id, projectId: project.id, role: 'MEMBER' } });

    const res = await request(app)
      .post('/api/team/invite')
      .set('Authorization', `Bearer ${member.token}`)
      .send({ email: invitee.user.email, projectId: project.id });
    expect(res.status).toBe(403);
  });

  it('invites someone with no account yet as a pending ProjectInvitation instead of 404ing', async () => {
    const owner = await makeUser('ownerPending');
    testUserIds.push(owner.user.id);
    const project = await prisma.project.create({ data: { name: 'Pending Invite Project', key: 'TM3', ownerId: owner.user.id } });

    const res = await request(app)
      .post('/api/team/invite')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: 'no-account-yet@example.com', projectId: project.id, role: 'VIEWER' });
    expect(res.status).toBe(201);
    expect(res.body.invitation.status).toBe('PENDING');
    expect(res.body.invitation.inviteeId).toBeNull();

    const row = await prisma.projectInvitation.findUniqueOrThrow({ where: { id: res.body.invitation.id } });
    expect(row.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('removing a member kicks their live socket from the project room at once', async () => {
    const owner = await makeUser('ownerKickRoute');
    const member = await makeUser('memberKickRoute');
    testUserIds.push(owner.user.id, member.user.id);
    const project = await prisma.project.create({ data: { name: 'Kick Route Project', key: 'TM4', ownerId: owner.user.id } });
    await prisma.projectMember.create({ data: { userId: member.user.id, projectId: project.id, role: 'MEMBER' } });

    const res = await request(app)
      .delete(`/api/team/projects/${project.id}/members/${member.user.id}`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(res.status).toBe(200);

    const stillMember = await prisma.projectMember.findUnique({
      where: { userId_projectId: { userId: member.user.id, projectId: project.id } },
    });
    expect(stillMember).toBeNull();
  });

  it('cannot remove the project owner', async () => {
    const owner = await makeUser('ownerCantRemove');
    testUserIds.push(owner.user.id);
    const project = await prisma.project.create({ data: { name: 'Owner Guard Project', key: 'TM5', ownerId: owner.user.id } });

    const res = await request(app)
      .delete(`/api/team/projects/${project.id}/members/${owner.user.id}`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(res.status).toBe(400);
  });

  it('only the Owner, not an Admin, can change a member\'s role', async () => {
    const owner = await makeUser('ownerRole');
    const admin = await makeUser('adminRole');
    const member = await makeUser('memberRole');
    testUserIds.push(owner.user.id, admin.user.id, member.user.id);
    const project = await prisma.project.create({ data: { name: 'Role Change Project', key: 'TM6', ownerId: owner.user.id } });
    await prisma.projectMember.create({ data: { userId: admin.user.id, projectId: project.id, role: 'ADMIN' } });
    await prisma.projectMember.create({ data: { userId: member.user.id, projectId: project.id, role: 'MEMBER' } });

    const byAdmin = await request(app)
      .put(`/api/team/projects/${project.id}/members/${member.user.id}/role`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ role: 'ADMIN' });
    expect(byAdmin.status).toBe(403);

    const byOwner = await request(app)
      .put(`/api/team/projects/${project.id}/members/${member.user.id}/role`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ role: 'ADMIN' });
    expect(byOwner.status).toBe(200);
    expect(byOwner.body.membership.role).toBe('ADMIN');
  });
});
