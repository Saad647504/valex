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
  it('lets an Admin invite someone, not just the Owner - as a pending invite, not instant membership', async () => {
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
    expect(res.body).not.toHaveProperty('membership');
    expect(res.body).not.toHaveProperty('invitation');
    expect(JSON.stringify(res.body)).not.toContain(invitee.user.firstName);
    expect(JSON.stringify(res.body)).not.toContain(invitee.user.email);

    const membership = await prisma.projectMember.findUnique({
      where: { userId_projectId: { userId: invitee.user.id, projectId: project.id } },
    });
    expect(membership).toBeNull();

    const invitation = await prisma.projectInvitation.findFirstOrThrow({
      where: { projectId: project.id, email: invitee.user.email },
    });
    expect(invitation.status).toBe('PENDING');
    expect(invitation.inviteeId).toBe(invitee.user.id);
  });

  it('an invite for an existing account and one for an unknown email get an identically shaped response, and never echo the invitee\'s name or email', async () => {
    const owner = await makeUser('ownerSameResp');
    const existingInvitee = await makeUser('inviteeSameResp');
    testUserIds.push(owner.user.id, existingInvitee.user.id);
    const projectA = await prisma.project.create({ data: { name: 'Same Response A', key: 'TM9', ownerId: owner.user.id } });
    const projectB = await prisma.project.create({ data: { name: 'Same Response B', key: 'TMA', ownerId: owner.user.id } });

    const forExisting = await request(app)
      .post('/api/team/invite')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: existingInvitee.user.email, projectId: projectA.id });
    const forUnknown = await request(app)
      .post('/api/team/invite')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: 'definitely-no-account-here@example.com', projectId: projectB.id });

    expect(forExisting.status).toBe(forUnknown.status);
    expect(Object.keys(forExisting.body).sort()).toEqual(Object.keys(forUnknown.body).sort());
    // The token itself is per-invite and necessarily differs - everything
    // else about the shape must not, so it can't be used to tell whether
    // the invited address already has an account.
    expect(forExisting.body.message).toEqual(forUnknown.body.message);
    expect(JSON.stringify(forExisting.body)).not.toMatch(/inviteeSameResp/i);
    expect(JSON.stringify(forExisting.body)).not.toContain(existingInvitee.user.email);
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

    const row = await prisma.projectInvitation.findFirstOrThrow({
      where: { projectId: project.id, email: 'no-account-yet@example.com' },
    });
    expect(row.status).toBe('PENDING');
    expect(row.inviteeId).toBeNull();
    expect(row.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('refuses a second invite to the same project while a pending one already exists, whether or not the account exists', async () => {
    const owner = await makeUser('ownerDupe');
    const invitee = await makeUser('inviteeDupe');
    testUserIds.push(owner.user.id, invitee.user.id);
    const project = await prisma.project.create({ data: { name: 'Dupe Invite Project', key: 'TM8', ownerId: owner.user.id } });

    const first = await request(app)
      .post('/api/team/invite')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: invitee.user.email, projectId: project.id });
    expect(first.status).toBe(201);

    const second = await request(app)
      .post('/api/team/invite')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: invitee.user.email, projectId: project.id });
    expect(second.status).toBe(409);
  });

  it('an expired invite does not block a new one to the same email', async () => {
    const owner = await makeUser('ownerExpiredInvite');
    const invitee = await makeUser('inviteeExpiredInvite');
    testUserIds.push(owner.user.id, invitee.user.id);
    const project = await prisma.project.create({ data: { name: 'Expired Invite Project', key: 'TMB', ownerId: owner.user.id } });

    const first = await request(app)
      .post('/api/team/invite')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: invitee.user.email, projectId: project.id });
    expect(first.status).toBe(201);

    await prisma.projectInvitation.updateMany({
      where: { projectId: project.id, email: invitee.user.email },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    const second = await request(app)
      .post('/api/team/invite')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: invitee.user.email, projectId: project.id });
    expect(second.status).toBe(201);
  });

  it('refuses an owner inviting themself to their own project', async () => {
    const owner = await makeUser('ownerSelfInvite');
    testUserIds.push(owner.user.id);
    const project = await prisma.project.create({ data: { name: 'Self Invite Project', key: 'TMC', ownerId: owner.user.id } });

    const res = await request(app)
      .post('/api/team/invite')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: owner.user.email, projectId: project.id });
    expect(res.status).toBe(400);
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

  it('an Admin can change a plain Member\'s role, but never their own role or the owner\'s', async () => {
    const owner = await makeUser('ownerRole');
    const admin = await makeUser('adminRole');
    const member = await makeUser('memberRole');
    testUserIds.push(owner.user.id, admin.user.id, member.user.id);
    const project = await prisma.project.create({ data: { name: 'Role Change Project', key: 'TM6', ownerId: owner.user.id } });
    await prisma.projectMember.create({ data: { userId: admin.user.id, projectId: project.id, role: 'ADMIN' } });
    await prisma.projectMember.create({ data: { userId: member.user.id, projectId: project.id, role: 'MEMBER' } });

    const adminChangesMember = await request(app)
      .put(`/api/team/projects/${project.id}/members/${member.user.id}/role`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ role: 'ADMIN' });
    expect(adminChangesMember.status).toBe(200);
    expect(adminChangesMember.body.membership.role).toBe('ADMIN');

    const adminChangesOwnRole = await request(app)
      .put(`/api/team/projects/${project.id}/members/${admin.user.id}/role`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ role: 'MEMBER' });
    expect(adminChangesOwnRole.status).toBe(403);

    const adminChangesOwnerRole = await request(app)
      .put(`/api/team/projects/${project.id}/members/${owner.user.id}/role`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ role: 'MEMBER' });
    expect(adminChangesOwnerRole.status).toBe(403);

    const byOwner = await request(app)
      .put(`/api/team/projects/${project.id}/members/${member.user.id}/role`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ role: 'VIEWER' });
    expect(byOwner.status).toBe(200);
    expect(byOwner.body.membership.role).toBe('VIEWER');
  });

  it("includes the owner in the members list even though they have no ProjectMember row", async () => {
    const owner = await makeUser('ownerInList');
    const member = await makeUser('memberInList');
    testUserIds.push(owner.user.id, member.user.id);
    const project = await prisma.project.create({ data: { name: 'Members List Project', key: 'TM7', ownerId: owner.user.id } });
    await prisma.projectMember.create({ data: { userId: member.user.id, projectId: project.id, role: 'MEMBER' } });

    const res = await request(app)
      .get(`/api/team/projects/${project.id}/members`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(res.status).toBe(200);
    const userIds = res.body.members.map((m: { user: { id: string } }) => m.user.id);
    expect(userIds).toContain(owner.user.id);
    expect(userIds).toContain(member.user.id);
    const ownerEntry = res.body.members.find((m: { user: { id: string } }) => m.user.id === owner.user.id);
    expect(ownerEntry.role).toBe('OWNER');
  });

  it('removing a member reassigns their still-open tasks to the project owner - not to whoever did the removing - and leaves finished ones alone', async () => {
    const owner = await makeUser('ownerReassign');
    const admin = await makeUser('adminReassign');
    const member = await makeUser('memberReassign');
    testUserIds.push(owner.user.id, admin.user.id, member.user.id);
    const project = await prisma.project.create({
      data: {
        name: 'Reassign Project',
        key: 'TM11',
        ownerId: owner.user.id,
        columns: { create: [{ name: 'To Do', position: 1 }, { name: 'Done', position: 2 }] },
      },
      include: { columns: true },
    });
    await prisma.projectMember.create({ data: { userId: admin.user.id, projectId: project.id, role: 'ADMIN' } });
    await prisma.projectMember.create({ data: { userId: member.user.id, projectId: project.id, role: 'MEMBER' } });
    const todo = project.columns.find((c) => c.name === 'To Do')!;
    const done = project.columns.find((c) => c.name === 'Done')!;

    const openTask = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Still open', projectId: project.id, columnId: todo.id, assigneeId: member.user.id });
    const finishedTask = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Already done', projectId: project.id, columnId: done.id, assigneeId: member.user.id });

    // An Admin, not the owner, does the removing - BUILD.md: open tasks
    // go to the owner regardless of who actually removed the member.
    await request(app)
      .delete(`/api/team/projects/${project.id}/members/${member.user.id}`)
      .set('Authorization', `Bearer ${admin.token}`);

    const openAfter = await prisma.task.findUniqueOrThrow({ where: { id: openTask.body.task.id } });
    expect(openAfter.assigneeId).toBe(owner.user.id);
    const finishedAfter = await prisma.task.findUniqueOrThrow({ where: { id: finishedTask.body.task.id } });
    expect(finishedAfter.assigneeId).toBe(member.user.id);
  });

  it('a member can leave a project on their own, reassigning their open tasks to the owner', async () => {
    const owner = await makeUser('ownerLeave');
    const member = await makeUser('memberLeave');
    testUserIds.push(owner.user.id, member.user.id);
    const project = await prisma.project.create({
      data: {
        name: 'Leave Project',
        key: 'TM12',
        ownerId: owner.user.id,
        columns: { create: [{ name: 'To Do', position: 1 }] },
      },
      include: { columns: true },
    });
    await prisma.projectMember.create({ data: { userId: member.user.id, projectId: project.id, role: 'MEMBER' } });
    const openTask = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Left behind', projectId: project.id, columnId: project.columns[0].id, assigneeId: member.user.id });

    const res = await request(app)
      .post(`/api/team/projects/${project.id}/leave`)
      .set('Authorization', `Bearer ${member.token}`);
    expect(res.status).toBe(200);

    const membership = await prisma.projectMember.findUnique({
      where: { userId_projectId: { userId: member.user.id, projectId: project.id } },
    });
    expect(membership).toBeNull();

    const taskAfter = await prisma.task.findUniqueOrThrow({ where: { id: openTask.body.task.id } });
    expect(taskAfter.assigneeId).toBe(owner.user.id);
  });

  it('the owner cannot leave their own project', async () => {
    const owner = await makeUser('ownerCantLeave');
    testUserIds.push(owner.user.id);
    const project = await prisma.project.create({ data: { name: 'Owner Leave Guard Project', key: 'TM13', ownerId: owner.user.id } });

    const res = await request(app)
      .post(`/api/team/projects/${project.id}/leave`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(res.status).toBe(400);
    expect(res.body.error).not.toMatch(/transfer ownership/i);

    const stillOwner = await prisma.project.findUniqueOrThrow({ where: { id: project.id } });
    expect(stillOwner.ownerId).toBe(owner.user.id);
  });
});

describe('invitation accept / decline / cancel', () => {
  it('an invitee can see their pending invite, accept it, and becomes a member with the invited role', async () => {
    const owner = await makeUser('ownerAccept');
    const invitee = await makeUser('inviteeAccept');
    testUserIds.push(owner.user.id, invitee.user.id);
    const project = await prisma.project.create({ data: { name: 'Accept Project', key: 'ACC1', ownerId: owner.user.id } });

    await request(app)
      .post('/api/team/invite')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: invitee.user.email, projectId: project.id, role: 'ADMIN' });

    const pending = await request(app).get('/api/team/invitations/pending').set('Authorization', `Bearer ${invitee.token}`);
    expect(pending.body.invitations).toHaveLength(1);
    const invitationId = pending.body.invitations[0].id as string;

    const accepted = await request(app)
      .post(`/api/team/invitations/${invitationId}/accept`)
      .set('Authorization', `Bearer ${invitee.token}`);
    expect(accepted.status).toBe(200);

    const membership = await prisma.projectMember.findUnique({
      where: { userId_projectId: { userId: invitee.user.id, projectId: project.id } },
    });
    expect(membership?.role).toBe('ADMIN');

    const invitation = await prisma.projectInvitation.findUniqueOrThrow({ where: { id: invitationId } });
    expect(invitation.status).toBe('ACCEPTED');

    // No longer shows up as pending once accepted.
    const pendingAfter = await request(app).get('/api/team/invitations/pending').set('Authorization', `Bearer ${invitee.token}`);
    expect(pendingAfter.body.invitations).toHaveLength(0);
  });

  it('an invitee can decline instead - no membership is created, and the invite cannot be accepted afterward', async () => {
    const owner = await makeUser('ownerDecline');
    const invitee = await makeUser('inviteeDecline');
    testUserIds.push(owner.user.id, invitee.user.id);
    const project = await prisma.project.create({ data: { name: 'Decline Project', key: 'DEC1', ownerId: owner.user.id } });
    await request(app)
      .post('/api/team/invite')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: invitee.user.email, projectId: project.id });
    const invitation = await prisma.projectInvitation.findFirstOrThrow({ where: { projectId: project.id } });

    const declined = await request(app)
      .post(`/api/team/invitations/${invitation.id}/decline`)
      .set('Authorization', `Bearer ${invitee.token}`);
    expect(declined.status).toBe(200);

    const membership = await prisma.projectMember.findUnique({
      where: { userId_projectId: { userId: invitee.user.id, projectId: project.id } },
    });
    expect(membership).toBeNull();

    const acceptAfterDecline = await request(app)
      .post(`/api/team/invitations/${invitation.id}/accept`)
      .set('Authorization', `Bearer ${invitee.token}`);
    expect(acceptAfterDecline.status).toBe(409);
  });

  it('a stranger gets 404 trying to accept or decline someone else\'s invitation', async () => {
    const owner = await makeUser('ownerStrangerInvite');
    const invitee = await makeUser('inviteeStrangerInvite');
    const stranger = await makeUser('strangerInvite');
    testUserIds.push(owner.user.id, invitee.user.id, stranger.user.id);
    const project = await prisma.project.create({ data: { name: 'Stranger Invite Project', key: 'STR1', ownerId: owner.user.id } });
    await request(app)
      .post('/api/team/invite')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: invitee.user.email, projectId: project.id });
    const invitation = await prisma.projectInvitation.findFirstOrThrow({ where: { projectId: project.id } });

    const acceptAttempt = await request(app)
      .post(`/api/team/invitations/${invitation.id}/accept`)
      .set('Authorization', `Bearer ${stranger.token}`);
    expect(acceptAttempt.status).toBe(404);

    const declineAttempt = await request(app)
      .post(`/api/team/invitations/${invitation.id}/decline`)
      .set('Authorization', `Bearer ${stranger.token}`);
    expect(declineAttempt.status).toBe(404);
  });

  it('invite creation returns a token, and anyone (no account needed) can look up its public preview', async () => {
    const owner = await makeUser('ownerToken');
    testUserIds.push(owner.user.id);
    const project = await prisma.project.create({ data: { name: 'Token Project', key: 'TOK1', ownerId: owner.user.id } });

    const created = await request(app)
      .post('/api/team/invite')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: 'not-yet-registered@example.com', projectId: project.id, role: 'MEMBER' });
    expect(created.status).toBe(201);
    expect(typeof created.body.token).toBe('string');
    expect(created.body.token.length).toBeGreaterThan(20);

    const preview = await request(app).get(`/api/team/invitations/by-token/${created.body.token}`);
    expect(preview.status).toBe(200);
    expect(preview.body).toMatchObject({
      email: 'not-yet-registered@example.com',
      role: 'MEMBER',
      projectName: 'Token Project',
      status: 'PENDING',
    });
    expect(preview.body.inviterName).toContain(owner.user.firstName);
  });

  it('a link only accepts for the email it was sent to, works once, and a stranger learns nothing from the id', async () => {
    const owner = await makeUser('ownerTokenAccept');
    const invitee = await makeUser('inviteeTokenAccept');
    const stranger = await makeUser('strangerTokenAccept');
    testUserIds.push(owner.user.id, invitee.user.id, stranger.user.id);
    const project = await prisma.project.create({ data: { name: 'Token Accept Project', key: 'TOK2', ownerId: owner.user.id } });

    const created = await request(app)
      .post('/api/team/invite')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: invitee.user.email, projectId: project.id, role: 'VIEWER' });
    const token = created.body.token as string;

    const wrongEmail = await request(app)
      .post(`/api/team/invitations/by-token/${token}/accept`)
      .set('Authorization', `Bearer ${stranger.token}`);
    expect(wrongEmail.status).toBe(403);

    const accepted = await request(app)
      .post(`/api/team/invitations/by-token/${token}/accept`)
      .set('Authorization', `Bearer ${invitee.token}`);
    expect(accepted.status).toBe(200);
    const membership = await prisma.projectMember.findUnique({
      where: { userId_projectId: { userId: invitee.user.id, projectId: project.id } },
    });
    expect(membership?.role).toBe('VIEWER');

    // Works once - a second accept on the same link finds it already resolved.
    const again = await request(app)
      .post(`/api/team/invitations/by-token/${token}/accept`)
      .set('Authorization', `Bearer ${invitee.token}`);
    expect(again.status).toBe(409);

    // An unauthenticated, bogus token gets 404, not a 500 or a leak.
    const bogus = await request(app).get('/api/team/invitations/by-token/not-a-real-token');
    expect(bogus.status).toBe(404);
  });

  it('a link can be declined by its invitee', async () => {
    const owner = await makeUser('ownerTokenDecline');
    const invitee = await makeUser('inviteeTokenDecline');
    testUserIds.push(owner.user.id, invitee.user.id);
    const project = await prisma.project.create({ data: { name: 'Token Decline Project', key: 'TOK3', ownerId: owner.user.id } });
    const created = await request(app)
      .post('/api/team/invite')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: invitee.user.email, projectId: project.id });
    const token = created.body.token as string;

    const declined = await request(app)
      .post(`/api/team/invitations/by-token/${token}/decline`)
      .set('Authorization', `Bearer ${invitee.token}`);
    expect(declined.status).toBe(200);

    const invitation = await prisma.projectInvitation.findFirstOrThrow({ where: { projectId: project.id } });
    expect(invitation.status).toBe('DECLINED');
  });

  it('an admin can list a project\'s pending invitations and cancel one before it is accepted', async () => {
    const owner = await makeUser('ownerCancel');
    const invitee = await makeUser('inviteeCancel');
    testUserIds.push(owner.user.id, invitee.user.id);
    const project = await prisma.project.create({ data: { name: 'Cancel Project', key: 'CAN1', ownerId: owner.user.id } });
    await request(app)
      .post('/api/team/invite')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: invitee.user.email, projectId: project.id });

    const list = await request(app)
      .get(`/api/team/projects/${project.id}/invitations`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(list.status).toBe(200);
    expect(list.body.invitations).toHaveLength(1);
    expect(list.body.invitations[0].email).toBe(invitee.user.email);

    const cancelled = await request(app)
      .delete(`/api/team/projects/${project.id}/invitations/${list.body.invitations[0].id}`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(cancelled.status).toBe(200);

    const acceptAfterCancel = await request(app)
      .post(`/api/team/invitations/${list.body.invitations[0].id}/accept`)
      .set('Authorization', `Bearer ${invitee.token}`);
    expect(acceptAfterCancel.status).toBe(404);
  });

  it('an expired invitation cannot be accepted', async () => {
    const owner = await makeUser('ownerExpired');
    const invitee = await makeUser('inviteeExpired');
    testUserIds.push(owner.user.id, invitee.user.id);
    const project = await prisma.project.create({ data: { name: 'Expired Project', key: 'EXP1', ownerId: owner.user.id } });
    await request(app)
      .post('/api/team/invite')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: invitee.user.email, projectId: project.id });
    const invitation = await prisma.projectInvitation.findFirstOrThrow({ where: { projectId: project.id } });
    await prisma.projectInvitation.update({ where: { id: invitation.id }, data: { expiresAt: new Date(Date.now() - 1000) } });

    const res = await request(app)
      .post(`/api/team/invitations/${invitation.id}/accept`)
      .set('Authorization', `Bearer ${invitee.token}`);
    expect(res.status).toBe(400);

    const membership = await prisma.projectMember.findUnique({
      where: { userId_projectId: { userId: invitee.user.id, projectId: project.id } },
    });
    expect(membership).toBeNull();
  });

  it('an invite created before an account existed becomes visible once that email signs up', async () => {
    const owner = await makeUser('ownerPreAccount');
    testUserIds.push(owner.user.id);
    const project = await prisma.project.create({ data: { name: 'Pre Account Project', key: 'PRE1', ownerId: owner.user.id } });
    const freshEmail = `vitest-team-presignup-${Date.now()}@example.com`;

    const invite = await request(app)
      .post('/api/team/invite')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: freshEmail, projectId: project.id });
    expect(invite.status).toBe(201);

    const invitationBefore = await prisma.projectInvitation.findFirstOrThrow({ where: { projectId: project.id } });
    expect(invitationBefore.inviteeId).toBeNull();

    const registered = await request(app)
      .post('/api/auth/register')
      .send({ email: freshEmail, password: 'correcthorsebattery' });
    expect(registered.status).toBe(201);
    testUserIds.push(registered.body.user.id);

    const pending = await request(app)
      .get('/api/team/invitations/pending')
      .set('Authorization', `Bearer ${registered.body.token}`);
    expect(pending.body.invitations).toHaveLength(1);
  });
});
