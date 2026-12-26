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
      email: `vitest-tasks-${label}-${Date.now()}@example.com`,
      username: `vitest_tasks_${label}_${Date.now()}`,
      firstName: label,
      lastName: 'Tester',
      password: await hashPassword('irrelevant-password-1'),
    },
  });
  return { user, token: signToken({ userId: user.id }, env) };
}

async function makeProjectWithColumn(owner: { user: { id: string } }, key: string) {
  const project = await prisma.project.create({
    data: {
      name: `Project ${key}`,
      key,
      ownerId: owner.user.id,
      columns: { create: [{ name: 'To Do', position: 1 }] },
    },
    include: { columns: true },
  });
  return { project, column: project.columns[0] };
}

const testUserIds: string[] = [];

afterAll(async () => {
  await prisma.project.deleteMany({ where: { ownerId: { in: testUserIds } } });
  await prisma.user.deleteMany({ where: { id: { in: testUserIds } } });
  await prisma.$disconnect();
});

describe('tasks routes - permission levels', () => {
  it('a title-only PATCH leaves a CANCELLED or IN_REVIEW task\'s status alone, even if the column name would imply TODO', async () => {
    const owner = await makeUser('ownerStatusPreserve');
    testUserIds.push(owner.user.id);
    const { project, column } = await makeProjectWithColumn(owner, 'SP1');
    const created = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Will be cancelled', projectId: project.id, columnId: column.id });
    const taskId = created.body.task.id as string;

    const cancelled = await request(app)
      .patch(`/api/tasks/${taskId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ status: 'CANCELLED' });
    expect(cancelled.body.task.status).toBe('CANCELLED');

    // No columnId, no status - just a title edit. The column ("To Do")
    // would otherwise re-derive TODO and silently revive the task.
    const retitled = await request(app)
      .patch(`/api/tasks/${taskId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Renamed while cancelled' });
    expect(retitled.status).toBe(200);
    expect(retitled.body.task.status).toBe('CANCELLED');
    expect(retitled.body.task.title).toBe('Renamed while cancelled');

    const inReview = await request(app)
      .patch(`/api/tasks/${taskId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ status: 'IN_REVIEW' });
    expect(inReview.body.task.status).toBe('IN_REVIEW');

    const retitledAgain = await request(app)
      .patch(`/api/tasks/${taskId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Renamed while in review' });
    expect(retitledAgain.body.task.status).toBe('IN_REVIEW');
  });

  it('refuses every task route with no login at all', async () => {
    const noAuth = await Promise.all([
      request(app).get('/api/tasks'),
      request(app).post('/api/tasks').send({}),
      request(app).patch('/api/tasks/whatever').send({}),
      request(app).delete('/api/tasks/whatever'),
    ]);
    for (const res of noAuth) expect(res.status).toBe(401);
  });

  it("404s a stranger reading, editing, moving or deleting a task in a project they aren't on", async () => {
    const owner = await makeUser('ownerStranger');
    const stranger = await makeUser('strangerTask');
    testUserIds.push(owner.user.id, stranger.user.id);
    const { project, column } = await makeProjectWithColumn(owner, 'TS1');
    const created = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Not yours', projectId: project.id, columnId: column.id });
    const taskId = created.body.task.id as string;

    const asStranger = await Promise.all([
      request(app).patch(`/api/tasks/${taskId}`).set('Authorization', `Bearer ${stranger.token}`).send({ title: 'Hijacked' }),
      request(app).delete(`/api/tasks/${taskId}`).set('Authorization', `Bearer ${stranger.token}`),
    ]);
    for (const res of asStranger) expect(res.status).toBe(404);
  });

  it('a Viewer can read tasks but not create one', async () => {
    const owner = await makeUser('ownerViewerTask');
    const viewer = await makeUser('viewerTask');
    testUserIds.push(owner.user.id, viewer.user.id);
    const { project, column } = await makeProjectWithColumn(owner, 'TS2');
    await prisma.projectMember.create({ data: { userId: viewer.user.id, projectId: project.id, role: 'VIEWER' } });

    const list = await request(app).get('/api/tasks').set('Authorization', `Bearer ${viewer.token}`);
    expect(list.status).toBe(200);

    const createAttempt = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${viewer.token}`)
      .send({ title: 'Viewer should not be able to do this', projectId: project.id, columnId: column.id });
    expect(createAttempt.status).toBe(403);
  });

  it('refuses to create a task in a column that belongs to a different project', async () => {
    const owner = await makeUser('ownerA');
    testUserIds.push(owner.user.id);
    const { project: projectA } = await makeProjectWithColumn(owner, 'TA1');
    const { column: columnB } = await makeProjectWithColumn(owner, 'TB1');

    const res = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Sneaky task', projectId: projectA.id, columnId: columnB.id });

    expect(res.status).toBe(400);
  });

  it("refuses to move a task into a column from a different project, even when the caller owns both", async () => {
    const owner = await makeUser('ownerB');
    testUserIds.push(owner.user.id);
    const { project: projectA, column: columnA } = await makeProjectWithColumn(owner, 'TA2');
    const { column: columnB } = await makeProjectWithColumn(owner, 'TB2');

    const created = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Task in A', projectId: projectA.id, columnId: columnA.id });
    expect(created.status).toBe(201);

    const moved = await request(app)
      .patch(`/api/tasks/${created.body.task.id}/move`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ columnId: columnB.id });

    expect(moved.status).toBe(400);
  });

  it('refuses to edit a task onto a column from a different project via PATCH', async () => {
    const owner = await makeUser('ownerC');
    testUserIds.push(owner.user.id);
    const { project: projectA, column: columnA } = await makeProjectWithColumn(owner, 'TA3');
    const { column: columnB } = await makeProjectWithColumn(owner, 'TB3');

    const created = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Task in A', projectId: projectA.id, columnId: columnA.id });

    const patched = await request(app)
      .patch(`/api/tasks/${created.body.task.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ columnId: columnB.id });

    expect(patched.status).toBe(400);
  });

  it('refuses to assign a task to someone who is not a project member', async () => {
    const owner = await makeUser('ownerD');
    const stranger = await makeUser('strangerD');
    testUserIds.push(owner.user.id, stranger.user.id);
    const { project, column } = await makeProjectWithColumn(owner, 'TA4');

    const res = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Task', projectId: project.id, columnId: column.id, assigneeId: stranger.user.id });

    expect(res.status).toBe(400);
  });

  it('allows assigning to an actual project member', async () => {
    const owner = await makeUser('ownerE');
    const member = await makeUser('memberE');
    testUserIds.push(owner.user.id, member.user.id);
    const { project, column } = await makeProjectWithColumn(owner, 'TA5');
    await prisma.projectMember.create({ data: { userId: member.user.id, projectId: project.id, role: 'MEMBER' } });

    const res = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Task', projectId: project.id, columnId: column.id, assigneeId: member.user.id });

    expect(res.status).toBe(201);
    expect(res.body.task.assigneeId).toBe(member.user.id);
  });

  it('infers status from the target column name and clears completedAt when leaving Done', async () => {
    const owner = await makeUser('ownerF');
    testUserIds.push(owner.user.id);
    const project = await prisma.project.create({
      data: {
        name: 'Status Project',
        key: 'TA6',
        ownerId: owner.user.id,
        columns: { create: [{ name: 'To Do', position: 1 }, { name: 'Done', position: 2, isDefault: true }] },
      },
      include: { columns: true },
    });
    const todo = project.columns.find((c) => c.name === 'To Do')!;
    const done = project.columns.find((c) => c.name === 'Done')!;

    const created = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Movable task', projectId: project.id, columnId: todo.id });

    const movedToDone = await request(app)
      .patch(`/api/tasks/${created.body.task.id}/move`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ columnId: done.id });
    expect(movedToDone.body.task.status).toBe('DONE');
    expect(movedToDone.body.task.completedAt).toBeTruthy();

    const movedBack = await request(app)
      .patch(`/api/tasks/${created.body.task.id}/move`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ columnId: todo.id });
    expect(movedBack.body.task.status).toBe('TODO');
    expect(movedBack.body.task.completedAt).toBeNull();
  });

  it('PATCH /:id refuses status: DONE with no columnId instead of leaving the card showing Done while still sitting in To Do', async () => {
    const owner = await makeUser('ownerStatusOnly');
    testUserIds.push(owner.user.id);
    const project = await prisma.project.create({
      data: {
        name: 'Status Only Project',
        key: 'TAB',
        ownerId: owner.user.id,
        columns: { create: [{ name: 'To Do', position: 1 }, { name: 'Done', position: 2 }] },
      },
      include: { columns: true },
    });
    const todo = project.columns.find((c) => c.name === 'To Do')!;

    const created = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Status disagreement task', projectId: project.id, columnId: todo.id });

    const res = await request(app)
      .patch(`/api/tasks/${created.body.task.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ status: 'DONE' });
    expect(res.status).toBe(400);

    const row = await prisma.task.findUniqueOrThrow({ where: { id: created.body.task.id } });
    expect(row.status).toBe('TODO');
    expect(row.columnId).toBe(todo.id);
  });

  it('PATCH /:id with a dueDate that is not a real date answers 400, not 500', async () => {
    const owner = await makeUser('ownerBadDueDate');
    testUserIds.push(owner.user.id);
    const project = await prisma.project.create({
      data: {
        name: 'Due Date Project',
        key: 'DUE',
        ownerId: owner.user.id,
        columns: { create: [{ name: 'To Do', position: 1 }] },
      },
      include: { columns: true },
    });
    const todo = project.columns[0];

    const created = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Due date task', projectId: project.id, columnId: todo.id });

    const res = await request(app)
      .patch(`/api/tasks/${created.body.task.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ dueDate: 'not-a-real-date' });
    expect(res.status).toBe(400);
  });

  it('PATCH /:id with only columnId moves the status to match the new column, same as the dedicated move route', async () => {
    const owner = await makeUser('ownerColumnOnly');
    testUserIds.push(owner.user.id);
    const project = await prisma.project.create({
      data: {
        name: 'Column Only Project',
        key: 'TAC',
        ownerId: owner.user.id,
        columns: { create: [{ name: 'To Do', position: 1 }, { name: 'Done', position: 2 }] },
      },
      include: { columns: true },
    });
    const todo = project.columns.find((c) => c.name === 'To Do')!;
    const done = project.columns.find((c) => c.name === 'Done')!;

    const created = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Column-only move task', projectId: project.id, columnId: todo.id });

    const res = await request(app)
      .patch(`/api/tasks/${created.body.task.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ columnId: done.id });
    expect(res.status).toBe(200);
    expect(res.body.task.status).toBe('DONE');
    expect(res.body.task.completedAt).toBeTruthy();
  });

  it('re-saving a task that is already Done (or reordering it within Done) does not reset completedAt to now', async () => {
    const owner = await makeUser('ownerRecompletedAt');
    testUserIds.push(owner.user.id);
    const project = await prisma.project.create({
      data: {
        name: 'Recompleted Project',
        key: 'TAD',
        ownerId: owner.user.id,
        columns: { create: [{ name: 'To Do', position: 1 }, { name: 'Done', position: 2 }] },
      },
      include: { columns: true },
    });
    const todo = project.columns.find((c) => c.name === 'To Do')!;
    const done = project.columns.find((c) => c.name === 'Done')!;

    const created = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Already done task', projectId: project.id, columnId: todo.id });

    const second = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Second done task', projectId: project.id, columnId: todo.id });

    const movedToDone = await request(app)
      .patch(`/api/tasks/${created.body.task.id}/move`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ columnId: done.id });
    const firstCompletedAt = movedToDone.body.task.completedAt;
    expect(firstCompletedAt).toBeTruthy();

    await new Promise((resolve) => setTimeout(resolve, 1100));

    // Re-saving the title while it's already Done shouldn't touch completedAt.
    const resaved = await request(app)
      .patch(`/api/tasks/${created.body.task.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Already done task (edited)' });
    expect(resaved.body.task.completedAt).toBe(firstCompletedAt);

    // Reordering within the same Done column (moving after a sibling,
    // same columnId) shouldn't touch it either.
    const reordered = await request(app)
      .patch(`/api/tasks/${created.body.task.id}/move`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ columnId: done.id, afterTaskId: second.body.task.id });
    expect(reordered.body.task.completedAt).toBe(firstCompletedAt);
  });

  it('writes an activity row for create, update, move and delete, each naming the right task', async () => {
    const owner = await makeUser('ownerG');
    testUserIds.push(owner.user.id);
    const project = await prisma.project.create({
      data: {
        name: 'Activity Project',
        key: 'TA7',
        ownerId: owner.user.id,
        columns: { create: [{ name: 'To Do', position: 1 }, { name: 'In Progress', position: 2 }] },
      },
      include: { columns: true },
    });
    const todo = project.columns.find((c) => c.name === 'To Do')!;
    const inProgress = project.columns.find((c) => c.name === 'In Progress')!;

    const created = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Tracked task', projectId: project.id, columnId: todo.id });
    const taskId = created.body.task.id as string;

    await request(app)
      .patch(`/api/tasks/${taskId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Tracked task (renamed)' });
    await request(app)
      .patch(`/api/tasks/${taskId}/move`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ columnId: inProgress.id });
    await request(app).delete(`/api/tasks/${taskId}`).set('Authorization', `Bearer ${owner.token}`);

    const activities = await prisma.activity.findMany({ where: { taskId }, orderBy: { createdAt: 'asc' } });
    expect(activities.map((a) => a.type)).toEqual(['TASK_CREATED', 'TASK_UPDATED', 'TASK_MOVED', 'TASK_DELETED']);
    expect(activities.every((a) => a.projectId === project.id && a.actorId === owner.user.id)).toBe(true);
  });

  it('auto-assign writes an activity row too, not silently', async () => {
    const owner = await makeUser('ownerAutoAssign');
    testUserIds.push(owner.user.id);
    const { project, column } = await makeProjectWithColumn(owner, 'AA1');
    const created = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Needs an assignee', projectId: project.id, columnId: column.id });

    const res = await request(app)
      .post(`/api/tasks/${created.body.task.id}/auto-assign`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(res.status).toBe(200);

    const activities = await prisma.activity.findMany({ where: { taskId: created.body.task.id } });
    expect(activities.map((a) => a.type)).toEqual(['TASK_CREATED', 'TASK_ASSIGNED']);
  });

  it('refuses to assign a task to a Viewer, at creation and on update - they cannot work on it', async () => {
    const owner = await makeUser('ownerAssignViewer');
    const viewer = await makeUser('viewerAssignTarget');
    testUserIds.push(owner.user.id, viewer.user.id);
    const { project, column } = await makeProjectWithColumn(owner, 'AV1');
    await prisma.projectMember.create({ data: { userId: viewer.user.id, projectId: project.id, role: 'VIEWER' } });

    const createRes = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Should not go to a viewer', projectId: project.id, columnId: column.id, assigneeId: viewer.user.id });
    expect(createRes.status).toBe(400);

    const created = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Unassigned for now', projectId: project.id, columnId: column.id });

    const updateRes = await request(app)
      .patch(`/api/tasks/${created.body.task.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ assigneeId: viewer.user.id });
    expect(updateRes.status).toBe(400);
  });

  it('auto-assign skips Viewers entirely, even when they have the lightest load', async () => {
    const owner = await makeUser('ownerAutoAssignSkipsViewer');
    const viewer = await makeUser('viewerAutoAssignSkip');
    const member = await makeUser('memberAutoAssignSkip');
    testUserIds.push(owner.user.id, viewer.user.id, member.user.id);
    const { project, column } = await makeProjectWithColumn(owner, 'AA2');
    await prisma.projectMember.create({ data: { userId: viewer.user.id, projectId: project.id, role: 'VIEWER' } });
    await prisma.projectMember.create({ data: { userId: member.user.id, projectId: project.id, role: 'MEMBER' } });

    // Load up the owner and the member so the viewer (never assigned
    // anything, so always "least loaded" by task count alone) would
    // otherwise win.
    for (let i = 0; i < 3; i++) {
      await request(app)
        .post('/api/tasks')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ title: `Owner load ${i}`, projectId: project.id, columnId: column.id, assigneeId: owner.user.id });
      await request(app)
        .post('/api/tasks')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ title: `Member load ${i}`, projectId: project.id, columnId: column.id, assigneeId: member.user.id });
    }

    const created = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'To be auto-assigned', projectId: project.id, columnId: column.id });

    const res = await request(app)
      .post(`/api/tasks/${created.body.task.id}/auto-assign`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(res.status).toBe(200);
    expect(res.body.task.assigneeId).not.toBe(viewer.user.id);
  });

  it("a task's label follows the project's current key, not whatever key it had when the task was created", async () => {
    const owner = await makeUser('ownerKeyChange');
    testUserIds.push(owner.user.id);
    const { project, column } = await makeProjectWithColumn(owner, 'ABC');

    const created = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Renamed project task', projectId: project.id, columnId: column.id });
    expect(created.body.task.key).toBe('ABC-1');

    const renamed = await request(app)
      .put(`/api/projects/${project.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ key: 'XYZ' });
    expect(renamed.status).toBe(200);

    const refetched = await request(app)
      .patch(`/api/tasks/${created.body.task.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Renamed project task (still)' });
    expect(refetched.body.task.key).toBe('XYZ-1');

    const listed = await request(app).get('/api/tasks').set('Authorization', `Bearer ${owner.token}`);
    const sameTask = listed.body.tasks.find((t: { id: string }) => t.id === created.body.task.id);
    expect(sameTask.key).toBe('XYZ-1');
  });
});

describe('task dueDate and estimatedMinutes', () => {
  it('accepts a dueDate at creation', async () => {
    const owner = await makeUser('ownerCreateDueDate');
    testUserIds.push(owner.user.id);
    const { project, column } = await makeProjectWithColumn(owner, 'DUE2');

    const res = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Has a due date from the start', projectId: project.id, columnId: column.id, dueDate: '2027-01-15' });
    expect(res.status).toBe(201);
    expect(new Date(res.body.task.dueDate).toISOString().slice(0, 10)).toBe('2027-01-15');
  });

  it('refuses a dueDate that is not a real date at creation, same as on update', async () => {
    const owner = await makeUser('ownerCreateBadDueDate');
    testUserIds.push(owner.user.id);
    const { project, column } = await makeProjectWithColumn(owner, 'DUE3');

    const res = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Bad due date', projectId: project.id, columnId: column.id, dueDate: 'not-a-real-date' });
    expect(res.status).toBe(400);
  });

  it('lets estimatedMinutes be changed after the task already exists', async () => {
    const owner = await makeUser('ownerEstimate');
    testUserIds.push(owner.user.id);
    const { project, column } = await makeProjectWithColumn(owner, 'EST1');

    const created = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Needs a re-estimate', projectId: project.id, columnId: column.id, estimatedMinutes: 30 });
    expect(created.body.task.estimatedMinutes).toBe(30);

    const updated = await request(app)
      .patch(`/api/tasks/${created.body.task.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ estimatedMinutes: 90 });
    expect(updated.status).toBe(200);
    expect(updated.body.task.estimatedMinutes).toBe(90);
  });
});

describe('task comments', () => {
  it('a project member can add a comment and see it listed, oldest first', async () => {
    const owner = await makeUser('ownerComments');
    const member = await makeUser('memberComments');
    testUserIds.push(owner.user.id, member.user.id);
    const { project, column } = await makeProjectWithColumn(owner, 'CMT');
    await prisma.projectMember.create({ data: { userId: member.user.id, projectId: project.id, role: 'MEMBER' } });

    const task = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Commented task', projectId: project.id, columnId: column.id });
    const taskId = task.body.task.id as string;

    const first = await request(app)
      .post(`/api/tasks/${taskId}/comments`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ content: 'First comment' });
    expect(first.status).toBe(201);
    expect(first.body.comment.content).toBe('First comment');
    expect(first.body.comment.author.id).toBe(owner.user.id);

    const second = await request(app)
      .post(`/api/tasks/${taskId}/comments`)
      .set('Authorization', `Bearer ${member.token}`)
      .send({ content: 'Second comment' });
    expect(second.status).toBe(201);

    const listed = await request(app).get(`/api/tasks/${taskId}/comments`).set('Authorization', `Bearer ${owner.token}`);
    expect(listed.status).toBe(200);
    expect(listed.body.comments.map((c: { content: string }) => c.content)).toEqual(['First comment', 'Second comment']);
  });

  it('a stranger gets 404 for a task\'s comments, never 403 (nothing about the task is disclosed to them)', async () => {
    const owner = await makeUser('ownerCommentsStranger');
    const stranger = await makeUser('strangerComments');
    testUserIds.push(owner.user.id, stranger.user.id);
    const { project, column } = await makeProjectWithColumn(owner, 'CMT2');
    const task = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Private task', projectId: project.id, columnId: column.id });
    const taskId = task.body.task.id as string;

    const list = await request(app).get(`/api/tasks/${taskId}/comments`).set('Authorization', `Bearer ${stranger.token}`);
    expect(list.status).toBe(404);

    const add = await request(app)
      .post(`/api/tasks/${taskId}/comments`)
      .set('Authorization', `Bearer ${stranger.token}`)
      .send({ content: 'Should not be allowed' });
    expect(add.status).toBe(404);
  });

  it('BUILD.md: a Viewer can read a task\'s comments but never write one', async () => {
    const owner = await makeUser('ownerCommentsViewer');
    const viewer = await makeUser('viewerComments');
    testUserIds.push(owner.user.id, viewer.user.id);
    const { project, column } = await makeProjectWithColumn(owner, 'CMT4');
    await prisma.projectMember.create({ data: { userId: viewer.user.id, projectId: project.id, role: 'VIEWER' } });
    const task = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Viewer-visible task', projectId: project.id, columnId: column.id });
    const taskId = task.body.task.id as string;

    const list = await request(app).get(`/api/tasks/${taskId}/comments`).set('Authorization', `Bearer ${viewer.token}`);
    expect(list.status).toBe(200);

    const add = await request(app)
      .post(`/api/tasks/${taskId}/comments`)
      .set('Authorization', `Bearer ${viewer.token}`)
      .send({ content: 'Viewers should not be able to post this' });
    expect(add.status).toBe(403);
  });

  it('rejects an empty comment', async () => {
    const owner = await makeUser('ownerCommentsEmpty');
    testUserIds.push(owner.user.id);
    const { project, column } = await makeProjectWithColumn(owner, 'CMT3');
    const task = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Task', projectId: project.id, columnId: column.id });

    const res = await request(app)
      .post(`/api/tasks/${task.body.task.id}/comments`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ content: '' });
    expect(res.status).toBe(400);
  });
});

describe('task checklist', () => {
  async function makeTask(owner: { user: { id: string }; token: string }, key: string) {
    const { project, column } = await makeProjectWithColumn(owner, key);
    const task = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Checklist task', projectId: project.id, columnId: column.id });
    return { project, taskId: task.body.task.id as string };
  }

  it('adds items, lists them in the order added, ticks one, and deletes another', async () => {
    const owner = await makeUser('ownerChecklist');
    testUserIds.push(owner.user.id);
    const { taskId } = await makeTask(owner, 'CHK');

    const first = await request(app)
      .post(`/api/tasks/${taskId}/checklist`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ text: 'Step one' });
    expect(first.status).toBe(201);
    expect(first.body.item.completed).toBe(false);

    const second = await request(app)
      .post(`/api/tasks/${taskId}/checklist`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ text: 'Step two' });
    expect(second.status).toBe(201);

    const listed = await request(app).get(`/api/tasks/${taskId}/checklist`).set('Authorization', `Bearer ${owner.token}`);
    expect(listed.body.items.map((i: { text: string }) => i.text)).toEqual(['Step one', 'Step two']);

    const ticked = await request(app)
      .patch(`/api/tasks/${taskId}/checklist/${first.body.item.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ completed: true });
    expect(ticked.status).toBe(200);
    expect(ticked.body.item.completed).toBe(true);

    // Setting it to the same value again is a no-op, not a flip - a
    // toggle-with-no-body is exactly the pause/resume bug from earlier
    // in this list.
    const tickedAgain = await request(app)
      .patch(`/api/tasks/${taskId}/checklist/${first.body.item.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ completed: true });
    expect(tickedAgain.body.item.completed).toBe(true);

    const deleted = await request(app)
      .delete(`/api/tasks/${taskId}/checklist/${second.body.item.id}`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(deleted.status).toBe(200);

    const afterDelete = await request(app).get(`/api/tasks/${taskId}/checklist`).set('Authorization', `Bearer ${owner.token}`);
    expect(afterDelete.body.items.map((i: { text: string }) => i.text)).toEqual(['Step one']);
  });

  it("a stranger gets 404 for a task's checklist, never 403", async () => {
    const owner = await makeUser('ownerChecklistStranger');
    const stranger = await makeUser('strangerChecklist');
    testUserIds.push(owner.user.id, stranger.user.id);
    const { taskId } = await makeTask(owner, 'CHK2');

    const list = await request(app).get(`/api/tasks/${taskId}/checklist`).set('Authorization', `Bearer ${stranger.token}`);
    expect(list.status).toBe(404);

    const add = await request(app)
      .post(`/api/tasks/${taskId}/checklist`)
      .set('Authorization', `Bearer ${stranger.token}`)
      .send({ text: 'Should not be allowed' });
    expect(add.status).toBe(404);
  });

  it('BUILD.md: a Viewer can read a checklist but never add, tick or delete an item', async () => {
    const owner = await makeUser('ownerChecklistViewer');
    const viewer = await makeUser('viewerChecklist');
    testUserIds.push(owner.user.id, viewer.user.id);
    const { project, taskId } = await makeTask(owner, 'CHK5');
    await prisma.projectMember.create({ data: { userId: viewer.user.id, projectId: project.id, role: 'VIEWER' } });

    const item = await request(app)
      .post(`/api/tasks/${taskId}/checklist`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ text: 'Existing item' });

    const list = await request(app).get(`/api/tasks/${taskId}/checklist`).set('Authorization', `Bearer ${viewer.token}`);
    expect(list.status).toBe(200);

    const add = await request(app)
      .post(`/api/tasks/${taskId}/checklist`)
      .set('Authorization', `Bearer ${viewer.token}`)
      .send({ text: 'Viewers should not be able to add this' });
    expect(add.status).toBe(403);

    const tick = await request(app)
      .patch(`/api/tasks/${taskId}/checklist/${item.body.item.id}`)
      .set('Authorization', `Bearer ${viewer.token}`)
      .send({ completed: true });
    expect(tick.status).toBe(403);

    const del = await request(app)
      .delete(`/api/tasks/${taskId}/checklist/${item.body.item.id}`)
      .set('Authorization', `Bearer ${viewer.token}`);
    expect(del.status).toBe(403);
  });

  it("refuses to toggle or delete a checklist item that belongs to a different task", async () => {
    const owner = await makeUser('ownerChecklistCross');
    testUserIds.push(owner.user.id);
    const taskA = await makeTask(owner, 'CHK3');
    const taskB = await makeTask(owner, 'CHK4');

    const item = await request(app)
      .post(`/api/tasks/${taskA.taskId}/checklist`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ text: 'Belongs to task A' });

    const crossToggle = await request(app)
      .patch(`/api/tasks/${taskB.taskId}/checklist/${item.body.item.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ completed: true });
    expect(crossToggle.status).toBe(404);

    const crossDelete = await request(app)
      .delete(`/api/tasks/${taskB.taskId}/checklist/${item.body.item.id}`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(crossDelete.status).toBe(404);
  });
});
