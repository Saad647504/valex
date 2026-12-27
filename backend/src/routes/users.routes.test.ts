import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '@/app';
import { loadEnv } from '@/config/env';
import { hashPassword, signToken } from '@/lib/auth';
import { cleanupExpiredDemoUsers } from '@/jobs/demoCleanup';
import { prisma } from '@/lib/prisma';

const env = loadEnv();
const app = createApp(env);

async function makeUser(label: string) {
  const user = await prisma.user.create({
    data: {
      email: `vitest-users-${label}-${Date.now()}@example.com`,
      username: `vitest_users_${label}_${Date.now()}`,
      firstName: `Findme${label}`,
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

describe('users routes', () => {
  it('search only ever returns people who share a project with the caller', async () => {
    const searcher = await makeUser('searcher');
    const colleague = await makeUser('colleague');
    const outsider = await makeUser('outsider');
    testUserIds.push(searcher.user.id, colleague.user.id, outsider.user.id);
    const project = await prisma.project.create({ data: { name: 'Shared Search Project', key: 'US1', ownerId: searcher.user.id } });
    await prisma.projectMember.create({ data: { userId: colleague.user.id, projectId: project.id, role: 'MEMBER' } });

    const res = await request(app).get('/api/users/search?q=Findme').set('Authorization', `Bearer ${searcher.token}`);
    const ids = res.body.users.map((u: { id: string }) => u.id);
    expect(ids).toContain(colleague.user.id);
    expect(ids).not.toContain(outsider.user.id);
  });

  it('returns no results, not an error, for someone on no shared project at all', async () => {
    const lonely = await makeUser('lonely');
    testUserIds.push(lonely.user.id);
    const res = await request(app).get('/api/users/search?q=anybody').set('Authorization', `Bearer ${lonely.token}`);
    expect(res.status).toBe(200);
    expect(res.body.users).toEqual([]);
  });

  it('rejects a password change with the wrong current password, and never invalidates the session on failure', async () => {
    const user = await makeUser('pwfail');
    testUserIds.push(user.user.id);
    const res = await request(app)
      .put('/api/users/password')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ currentPassword: 'definitely-wrong', newPassword: 'brand-new-password-1' });
    // 403, not 401 - apiRequest() on the client treats any 401 as "the
    // session itself ended" and signs out. A wrong *current* password on
    // an otherwise-valid, still-logged-in request is a different thing
    // entirely, and must never cost the person their session.
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('WRONG_PASSWORD');
    expect(res.body.message).toBe('Current password is incorrect.');

    // The token from before the (failed) attempt still works.
    const stillIn = await request(app).get('/api/users/me').set('Authorization', `Bearer ${user.token}`);
    expect(stillIn.status).toBe(200);
  });

  it('still caps repeated wrong-password attempts at 10, even though they now answer 403 instead of 401', async () => {
    const user = await makeUser('pwLimit');
    testUserIds.push(user.user.id);
    const attempts = await Promise.all(
      Array.from({ length: 11 }, () =>
        request(app)
          .put('/api/users/password')
          .set('Authorization', `Bearer ${user.token}`)
          .send({ currentPassword: 'definitely-wrong', newPassword: 'brand-new-password-1' })
      )
    );
    const statuses = attempts.map((r) => r.status).sort((a, b) => a - b);
    expect(statuses.filter((s) => s === 403)).toHaveLength(10);
    expect(statuses.filter((s) => s === 429)).toHaveLength(1);
  });

  it('a successful password change logs out every other session (passwordChangedAt advances)', async () => {
    const user = await makeUser('pwok');
    testUserIds.push(user.user.id);
    const before = await prisma.user.findUniqueOrThrow({ where: { id: user.user.id } });
    // Wait past a whole second boundary so the password change is
    // unambiguously "after" the token's (whole-second) iat, avoiding
    // same-second flakiness in requireAuth's staleness check.
    await new Promise((resolve) => setTimeout(resolve, 1100));

    const res = await request(app)
      .put('/api/users/password')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ currentPassword: 'irrelevant-password-1', newPassword: 'brand-new-password-1' });
    expect(res.status).toBe(200);

    const after = await prisma.user.findUniqueOrThrow({ where: { id: user.user.id } });
    expect(after.passwordChangedAt.getTime()).toBeGreaterThan(before.passwordChangedAt.getTime());

    const reuse = await request(app).get('/api/users/me').set('Authorization', `Bearer ${user.token}`);
    expect(reuse.status).toBe(401);
  });

  it('returns a fresh token on password change, so the person who changed it stays logged in', async () => {
    const user = await makeUser('pwNewToken');
    testUserIds.push(user.user.id);
    await new Promise((resolve) => setTimeout(resolve, 1100));

    const res = await request(app)
      .put('/api/users/password')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ currentPassword: 'irrelevant-password-1', newPassword: 'brand-new-password-1' });
    expect(res.status).toBe(200);
    expect(typeof res.body.token).toBe('string');
    expect(res.body.token).not.toBe(user.token);

    const usingNewToken = await request(app).get('/api/users/me').set('Authorization', `Bearer ${res.body.token}`);
    expect(usingNewToken.status).toBe(200);
  });

  it('refuses an unknown field on the profile update instead of silently ignoring it', async () => {
    const user = await makeUser('strictprofile');
    testUserIds.push(user.user.id);
    const res = await request(app)
      .put('/api/users/profile')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ firstName: 'New', isAdmin: true });
    expect(res.status).toBe(400);
  });

  it('refuses to change an email to @system.internal - reserved for the Deleted User placeholder', async () => {
    const user = await makeUser('reservedEmailProfile');
    testUserIds.push(user.user.id);
    const res = await request(app)
      .put('/api/users/profile')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ email: 'anything@system.internal' });
    expect(res.status).toBe(400);

    const unchanged = await prisma.user.findUniqueOrThrow({ where: { id: user.user.id } });
    expect(unchanged.email).toBe(user.user.email);
  });

  it('refuses to change the email without the current password', async () => {
    const user = await makeUser('emailNoPassword');
    testUserIds.push(user.user.id);
    const res = await request(app)
      .put('/api/users/profile')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ email: `vitest-users-changed-${Date.now()}@example.com` });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('WRONG_PASSWORD');

    const unchanged = await prisma.user.findUniqueOrThrow({ where: { id: user.user.id } });
    expect(unchanged.email).toBe(user.user.email);
  });

  it('refuses to change the email with the wrong current password, and never invalidates the session', async () => {
    const user = await makeUser('emailWrongPassword');
    testUserIds.push(user.user.id);
    const res = await request(app)
      .put('/api/users/profile')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ email: `vitest-users-changed-${Date.now()}@example.com`, currentPassword: 'not-the-right-password' });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('WRONG_PASSWORD');
    expect(res.body.message).toBe('Current password is incorrect.');

    const unchanged = await prisma.user.findUniqueOrThrow({ where: { id: user.user.id } });
    expect(unchanged.email).toBe(user.user.email);

    const stillIn = await request(app).get('/api/users/me').set('Authorization', `Bearer ${user.token}`);
    expect(stillIn.status).toBe(200);
  });

  it('changes the email with the correct current password', async () => {
    const user = await makeUser('emailRightPassword');
    testUserIds.push(user.user.id);
    const newEmail = `vitest-users-changed-${Date.now()}@example.com`;
    const res = await request(app)
      .put('/api/users/profile')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ email: newEmail, currentPassword: 'irrelevant-password-1' });
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(newEmail);
  });

  it('does not require a password when nothing but non-email fields change', async () => {
    const user = await makeUser('noEmailChange');
    testUserIds.push(user.user.id);
    const res = await request(app)
      .put('/api/users/profile')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ firstName: 'Changed' });
    expect(res.status).toBe(200);
  });

  it('does not require a password when the email is sent unchanged', async () => {
    const user = await makeUser('sameemailresend');
    testUserIds.push(user.user.id);
    const res = await request(app)
      .put('/api/users/profile')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ email: user.user.email, firstName: 'Changed' });
    expect(res.status).toBe(200);
  });

  it('can set avatarColor, chosenDesk and reducedMotion', async () => {
    const user = await makeUser('prefs');
    testUserIds.push(user.user.id);
    const res = await request(app)
      .put('/api/users/profile')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ avatarColor: '#ff00aa', chosenDesk: 'walnut', reducedMotion: true });
    expect(res.status).toBe(200);
    expect(res.body.user.avatarColor).toBe('#ff00aa');
    expect(res.body.user.chosenDesk).toBe('walnut');
    expect(res.body.user.reducedMotion).toBe(true);
  });
});

describe('DELETE /api/users/me', () => {
  it('refuses with the wrong password, leaves the account untouched, and never invalidates the session', async () => {
    const user = await makeUser('wrongpw');
    testUserIds.push(user.user.id);

    const res = await request(app)
      .delete('/api/users/me')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ password: 'not-the-right-password' });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('WRONG_PASSWORD');
    expect(res.body.message).toBe('Password is incorrect.');

    const stillThere = await prisma.user.findUnique({ where: { id: user.user.id } });
    expect(stillThere).not.toBeNull();

    const stillIn = await request(app).get('/api/users/me').set('Authorization', `Bearer ${user.token}`);
    expect(stillIn.status).toBe(200);
  });

  it('deletes the account, reassigns tasks elsewhere to their owner, and reattributes authored content to a placeholder - without breaking demo cleanup', async () => {
    const leaver = await makeUser('leaver');
    const other = await makeUser('otherOwner');
    testUserIds.push(other.user.id);

    const otherProject = await prisma.project.create({
      data: {
        name: "Someone Else's Project",
        key: 'DELA',
        ownerId: other.user.id,
        columns: { create: [{ name: 'To Do', position: 1 }] },
      },
      include: { columns: true },
    });
    await prisma.projectMember.create({ data: { userId: leaver.user.id, projectId: otherProject.id, role: 'MEMBER' } });

    const createdByLeaver = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${leaver.token}`)
      .send({ title: 'Made by the leaver', projectId: otherProject.id, columnId: otherProject.columns[0].id });
    const taskId = createdByLeaver.body.task.id as string;

    await request(app)
      .patch(`/api/tasks/${taskId}`)
      .set('Authorization', `Bearer ${other.token}`)
      .send({ assigneeId: leaver.user.id });

    const comment = await request(app)
      .post(`/api/tasks/${taskId}/comments`)
      .set('Authorization', `Bearer ${leaver.token}`)
      .send({ content: 'A comment from the leaver' });

    const ownProject = await prisma.project.create({ data: { name: 'Own Project', key: 'DELB', ownerId: leaver.user.id } });

    const res = await request(app)
      .delete('/api/users/me')
      .set('Authorization', `Bearer ${leaver.token}`)
      .send({ password: 'irrelevant-password-1' });
    expect(res.status).toBe(200);

    expect(await prisma.user.findUnique({ where: { id: leaver.user.id } })).toBeNull();
    expect(await prisma.project.findUnique({ where: { id: ownProject.id } })).toBeNull();

    const taskAfter = await prisma.task.findUniqueOrThrow({ where: { id: taskId } });
    expect(taskAfter.assigneeId).toBe(other.user.id);

    const placeholder = await prisma.user.findUniqueOrThrow({ where: { email: 'deleted-user@system.internal' } });
    expect(placeholder.id).toBe('system-deleted-user');
    expect(taskAfter.creatorId).toBe(placeholder.id);

    const commentAfter = await prisma.comment.findUniqueOrThrow({ where: { id: comment.body.comment.id } });
    expect(commentAfter.authorId).toBe(placeholder.id);

    // A token for the deleted account no longer authenticates anything.
    const meAfter = await request(app).get('/api/users/me').set('Authorization', `Bearer ${leaver.token}`);
    expect(meAfter.status).toBe(401);

    // Adding this placeholder, and reattributing content to it, must not
    // make the unrelated demo-cleanup job start throwing.
    await expect(cleanupExpiredDemoUsers()).resolves.not.toThrow();
  });

  it('several different accounts deleting themselves at the same moment all succeed - the placeholder is pre-created, not raced into existence', async () => {
    const deleters = await Promise.all(Array.from({ length: 5 }, (_, i) => makeUser(`concurrentDeleter${i}`)));
    const owner = await makeUser('concurrentDeleteProjectOwner');
    testUserIds.push(owner.user.id);
    const project = await prisma.project.create({
      data: { name: 'Shared Project', key: 'DELC', ownerId: owner.user.id, columns: { create: [{ name: 'To Do', position: 1 }] } },
      include: { columns: true },
    });
    for (const d of deleters) {
      await prisma.projectMember.create({ data: { userId: d.user.id, projectId: project.id, role: 'MEMBER' } });
      const task = await request(app)
        .post('/api/tasks')
        .set('Authorization', `Bearer ${d.token}`)
        .send({ title: `Made by ${d.user.id}`, projectId: project.id, columnId: project.columns[0].id });
      await request(app)
        .post(`/api/tasks/${task.body.task.id}/comments`)
        .set('Authorization', `Bearer ${d.token}`)
        .send({ content: 'A comment' });
    }

    const results = await Promise.all(
      deleters.map((d) => request(app).delete('/api/users/me').set('Authorization', `Bearer ${d.token}`).send({ password: 'irrelevant-password-1' }))
    );
    expect(results.map((r) => r.status)).toEqual(deleters.map(() => 200));
  });

  it('a real sign-up for username "deleted_user" (underscore, unlike the placeholder\'s hyphen) never collides with it', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: `vitest-users-deleted-underscore-${Date.now()}@example.com`, username: 'deleted_user', password: 'irrelevant-password-1' });
    expect(res.status).toBe(201);
    testUserIds.push(res.body.user.id);
  });
});
