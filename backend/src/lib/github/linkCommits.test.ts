import { afterAll, describe, expect, it } from 'vitest';
import { hashPassword } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { recordCommitsAndFinishTasks } from './linkCommits';
import type { GithubCommitRef } from './client';

const testUserIds: string[] = [];

afterAll(async () => {
  await prisma.project.deleteMany({ where: { ownerId: { in: testUserIds } } });
  await prisma.user.deleteMany({ where: { id: { in: testUserIds } } });
});

async function makeUser(label: string) {
  const user = await prisma.user.create({
    data: {
      email: `vitest-linkcommits-${label}-${Date.now()}-${Math.random()}@example.com`,
      username: `vitest_linkcommits_${label}_${Date.now()}_${Math.floor(Math.random() * 1e6)}`,
      firstName: label,
      lastName: 'Tester',
      password: await hashPassword('irrelevant-password-1'),
    },
  });
  testUserIds.push(user.id);
  return user;
}

async function makeProject(ownerId: string, key: string) {
  return prisma.project.create({
    data: {
      name: `Project ${key}`,
      key,
      ownerId,
      columns: {
        create: [
          { name: 'To Do', position: 1 },
          { name: 'Done', position: 2, isDefault: true },
        ],
      },
    },
    include: { columns: true },
  });
}

async function makeTask(projectId: string, columnId: string, creatorId: string, number: number, title: string) {
  return prisma.task.create({ data: { title, number, status: 'TODO', priority: 'MEDIUM', position: number, projectId, columnId, creatorId } });
}

function commit(overrides: Partial<GithubCommitRef> & { sha: string; message: string }): GithubCommitRef {
  return {
    authorName: 'Someone',
    authorEmail: 'someone@example.com',
    authorLogin: null,
    authorGithubId: null,
    url: `https://github.com/example/example/commit/${overrides.sha}`,
    committedAt: new Date().toISOString(),
    ...overrides,
  };
}

describe('recordCommitsAndFinishTasks', () => {
  it('a default-branch commit with a finishing keyword moves the task to Done and records activity', async () => {
    const owner = await makeUser('finish-owner');
    const project = await makeProject(owner.id, 'FT1');
    const todo = project.columns.find((c) => c.name === 'To Do')!;
    const task = await makeTask(project.id, todo.id, owner.id, 1, 'Ship it');

    await prisma.$transaction((tx) =>
      recordCommitsAndFinishTasks(tx, {
        projectId: project.id,
        projectKey: 'FT1',
        reachedDefaultBranch: true,
        commits: [commit({ sha: 'sha-finish-1', message: 'fixes FT1-1' })],
      })
    );

    const updated = await prisma.task.findUniqueOrThrow({ where: { id: task.id } });
    expect(updated.status).toBe('DONE');
    expect(updated.columnId).toBe(project.columns.find((c) => c.name === 'Done')!.id);
    expect(updated.completedAt).not.toBeNull();

    const activity = await prisma.activity.findFirst({ where: { taskId: task.id, type: 'TASK_FINISHED_BY_COMMIT' } });
    expect(activity).not.toBeNull();
  });

  it('a mention with no finishing keyword links the commit without moving the task', async () => {
    const owner = await makeUser('link-owner');
    const project = await makeProject(owner.id, 'FT2');
    const todo = project.columns.find((c) => c.name === 'To Do')!;
    const task = await makeTask(project.id, todo.id, owner.id, 1, 'Still open');

    await prisma.$transaction((tx) =>
      recordCommitsAndFinishTasks(tx, {
        projectId: project.id,
        projectKey: 'FT2',
        reachedDefaultBranch: true,
        commits: [commit({ sha: 'sha-link-1', message: 'progress on FT2-1' })],
      })
    );

    const updated = await prisma.task.findUniqueOrThrow({ where: { id: task.id } });
    expect(updated.status).toBe('TODO');
    const link = await prisma.githubCommitTask.findFirst({ where: { taskId: task.id } });
    expect(link?.finishedTask).toBe(false);
  });

  it('a commit first seen on another branch only links - the task does not move', async () => {
    const owner = await makeUser('branch-owner');
    const project = await makeProject(owner.id, 'FT3');
    const todo = project.columns.find((c) => c.name === 'To Do')!;
    const task = await makeTask(project.id, todo.id, owner.id, 1, 'On a feature branch');

    await prisma.$transaction((tx) =>
      recordCommitsAndFinishTasks(tx, {
        projectId: project.id,
        projectKey: 'FT3',
        reachedDefaultBranch: false,
        commits: [commit({ sha: 'sha-branch-1', message: 'fixes FT3-1' })],
      })
    );

    expect((await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).status).toBe('TODO');
    const link = await prisma.githubCommitTask.findFirstOrThrow({ where: { taskId: task.id } });
    expect(link.finishedTask).toBe(false);

    // The same commit reaches the default branch later (a merge, or a
    // catch-up poll that now sees it there) - it finishes the task then.
    await prisma.$transaction((tx) =>
      recordCommitsAndFinishTasks(tx, {
        projectId: project.id,
        projectKey: 'FT3',
        reachedDefaultBranch: true,
        commits: [commit({ sha: 'sha-branch-1', message: 'fixes FT3-1' })],
      })
    );
    expect((await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).status).toBe('DONE');
  });

  it('never finishes the same commit/task pair twice, even if the task is dragged back out of Done', async () => {
    const owner = await makeUser('once-owner');
    const project = await makeProject(owner.id, 'FT4');
    const todo = project.columns.find((c) => c.name === 'To Do')!;
    const task = await makeTask(project.id, todo.id, owner.id, 1, 'Finish me once');

    const run = () =>
      prisma.$transaction((tx) =>
        recordCommitsAndFinishTasks(tx, {
          projectId: project.id,
          projectKey: 'FT4',
          reachedDefaultBranch: true,
          commits: [commit({ sha: 'sha-once-1', message: 'fixes FT4-1' })],
        })
      );

    await run();
    expect((await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).status).toBe('DONE');

    // A person drags it back out of Done.
    await prisma.task.update({ where: { id: task.id }, data: { columnId: todo.id, status: 'TODO', completedAt: null } });

    // The exact same commit is redelivered (a retried webhook) or
    // rediscovered by a catch-up poll - must not finish it again.
    await run();
    const afterReplay = await prisma.task.findUniqueOrThrow({ where: { id: task.id } });
    expect(afterReplay.status).toBe('TODO');

    const activities = await prisma.activity.findMany({ where: { taskId: task.id, type: 'TASK_FINISHED_BY_COMMIT' } });
    expect(activities).toHaveLength(1);
  });

  it('skips an unknown task number without touching anything else the commit names', async () => {
    const owner = await makeUser('unknown-owner');
    const project = await makeProject(owner.id, 'FT5');
    const todo = project.columns.find((c) => c.name === 'To Do')!;
    const realTask = await makeTask(project.id, todo.id, owner.id, 1, 'Real task');

    await prisma.$transaction((tx) =>
      recordCommitsAndFinishTasks(tx, {
        projectId: project.id,
        projectKey: 'FT5',
        reachedDefaultBranch: true,
        commits: [commit({ sha: 'sha-unknown-1', message: 'fixes FT5-999, also fixes FT5-1' })],
      })
    );

    expect((await prisma.task.findUniqueOrThrow({ where: { id: realTask.id } })).status).toBe('DONE');
    const unknownTask = await prisma.task.findFirst({ where: { projectId: project.id, number: 999 } });
    expect(unknownTask).toBeNull();
  });

  it('an old commit never finishes - or even links to - a task created after it', async () => {
    const owner = await makeUser('oldcommit-owner');
    const project = await makeProject(owner.id, 'FT11');
    const todo = project.columns.find((c) => c.name === 'To Do')!;
    const task = await makeTask(project.id, todo.id, owner.id, 1, 'Created after the commit');

    // A catch-up poll digging far enough back to find a commit made
    // before this task ever existed - the number it names only exists
    // now by coincidence (review point 2), so it must be treated as
    // unknown, exactly like a number nothing has ever used.
    const beforeTaskExisted = new Date(task.createdAt.getTime() - 60 * 60 * 1000).toISOString();
    await prisma.$transaction((tx) =>
      recordCommitsAndFinishTasks(tx, {
        projectId: project.id,
        projectKey: 'FT11',
        reachedDefaultBranch: true,
        commits: [commit({ sha: 'sha-old-1', message: 'fixes FT11-1', committedAt: beforeTaskExisted })],
      })
    );

    expect((await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).status).toBe('TODO');
    expect(await prisma.githubCommit.findUnique({ where: { projectId_sha: { projectId: project.id, sha: 'sha-old-1' } } })).toBeNull();
  });

  it('still matches a task created up to 5 minutes after the commit\'s own date - clock drift between computers, not a real ordering problem', async () => {
    const owner = await makeUser('skew-owner');
    const project = await makeProject(owner.id, 'FT11B');
    const todo = project.columns.find((c) => c.name === 'To Do')!;
    const task = await makeTask(project.id, todo.id, owner.id, 1, 'Created a moment after the commit, on paper');

    const threeMinutesBeforeTask = new Date(task.createdAt.getTime() - 3 * 60 * 1000).toISOString();
    await prisma.$transaction((tx) =>
      recordCommitsAndFinishTasks(tx, {
        projectId: project.id,
        projectKey: 'FT11B',
        reachedDefaultBranch: true,
        commits: [commit({ sha: 'sha-skew-1', message: 'fixes FT11B-1', committedAt: threeMinutesBeforeTask })],
      })
    );

    expect((await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).status).toBe('DONE');
  });

  it('returns the finished-task event for the caller to emit after its own transaction commits, and recordedAnything only when something actually changed', async () => {
    const owner = await makeUser('result-owner');
    const project = await makeProject(owner.id, 'FT12');
    const todo = project.columns.find((c) => c.name === 'To Do')!;
    const task = await makeTask(project.id, todo.id, owner.id, 1, 'Report back');

    const nothing = await prisma.$transaction((tx) =>
      recordCommitsAndFinishTasks(tx, {
        projectId: project.id,
        projectKey: 'FT12',
        reachedDefaultBranch: true,
        commits: [commit({ sha: 'sha-result-nothing', message: 'no task mentioned here' })],
      })
    );
    expect(nothing).toEqual({ finishedTasks: [], recordedAnything: false });

    const finished = await prisma.$transaction((tx) =>
      recordCommitsAndFinishTasks(tx, {
        projectId: project.id,
        projectKey: 'FT12',
        reachedDefaultBranch: true,
        commits: [commit({ sha: 'sha-result-finish', message: 'fixes FT12-1' })],
      })
    );
    expect(finished.recordedAnything).toBe(true);
    expect(finished.finishedTasks).toHaveLength(1);
    expect(finished.finishedTasks[0]).toMatchObject({ task: { id: task.id, status: 'DONE' }, toColumn: project.columns.find((c) => c.name === 'Done')!.id });
  });

  it('one commit naming two tasks finishes both', async () => {
    const owner = await makeUser('two-task-owner');
    const project = await makeProject(owner.id, 'FT6');
    const todo = project.columns.find((c) => c.name === 'To Do')!;
    const taskA = await makeTask(project.id, todo.id, owner.id, 1, 'A');
    const taskB = await makeTask(project.id, todo.id, owner.id, 2, 'B');

    await prisma.$transaction((tx) =>
      recordCommitsAndFinishTasks(tx, {
        projectId: project.id,
        projectKey: 'FT6',
        reachedDefaultBranch: true,
        commits: [commit({ sha: 'sha-two-1', message: 'fixes FT6-1 and fixes FT6-2' })],
      })
    );

    expect((await prisma.task.findUniqueOrThrow({ where: { id: taskA.id } })).status).toBe('DONE');
    expect((await prisma.task.findUniqueOrThrow({ where: { id: taskB.id } })).status).toBe('DONE');
  });

  it("attributes the activity to the author's own linked Valex account when they're a project member", async () => {
    const owner = await makeUser('attrib-owner');
    const author = await makeUser('attrib-author');
    const project = await makeProject(owner.id, 'FT7');
    await prisma.projectMember.create({ data: { userId: author.id, projectId: project.id, role: 'MEMBER' } });
    await prisma.githubIdentity.create({ data: { userId: author.id, githubUserId: 55501, githubLogin: 'attrib-author-gh' } });
    const todo = project.columns.find((c) => c.name === 'To Do')!;
    const task = await makeTask(project.id, todo.id, owner.id, 1, 'Attribute me');

    await prisma.$transaction((tx) =>
      recordCommitsAndFinishTasks(tx, {
        projectId: project.id,
        projectKey: 'FT7',
        reachedDefaultBranch: true,
        commits: [commit({ sha: 'sha-attrib-1', message: 'fixes FT7-1', authorGithubId: 55501, authorLogin: 'attrib-author-gh', authorName: 'Attrib Author' })],
      })
    );

    const activity = await prisma.activity.findFirstOrThrow({ where: { taskId: task.id, type: 'TASK_FINISHED_BY_COMMIT' } });
    expect(activity.actorId).toBe(author.id);
  });

  it('never attributes to a GitHub identity that is linked but not a member of this project', async () => {
    const owner = await makeUser('notmember-owner');
    const outsider = await makeUser('notmember-outsider');
    const project = await makeProject(owner.id, 'FT8');
    await prisma.githubIdentity.create({ data: { userId: outsider.id, githubUserId: 55502, githubLogin: 'outsider-gh' } });
    const todo = project.columns.find((c) => c.name === 'To Do')!;
    const task = await makeTask(project.id, todo.id, owner.id, 1, 'Not their project');

    await prisma.$transaction((tx) =>
      recordCommitsAndFinishTasks(tx, {
        projectId: project.id,
        projectKey: 'FT8',
        reachedDefaultBranch: true,
        commits: [commit({ sha: 'sha-notmember-1', message: 'fixes FT8-1', authorGithubId: 55502, authorLogin: 'outsider-gh' })],
      })
    );

    const activity = await prisma.activity.findFirstOrThrow({ where: { taskId: task.id, type: 'TASK_FINISHED_BY_COMMIT' } });
    expect(activity.actorId).toBe('system-github-actor');
  });

  it('falls back to the system GitHub actor when the author never linked an account', async () => {
    const owner = await makeUser('nolink-owner');
    const project = await makeProject(owner.id, 'FT9');
    const todo = project.columns.find((c) => c.name === 'To Do')!;
    const task = await makeTask(project.id, todo.id, owner.id, 1, 'Unlinked author');

    await prisma.$transaction((tx) =>
      recordCommitsAndFinishTasks(tx, {
        projectId: project.id,
        projectKey: 'FT9',
        reachedDefaultBranch: true,
        commits: [commit({ sha: 'sha-nolink-1', message: 'fixes FT9-1' })],
      })
    );

    const activity = await prisma.activity.findFirstOrThrow({ where: { taskId: task.id, type: 'TASK_FINISHED_BY_COMMIT' } });
    expect(activity.actorId).toBe('system-github-actor');
  });

  it('a commit mentioning no task at all is never stored', async () => {
    const owner = await makeUser('nomention-owner');
    const project = await makeProject(owner.id, 'FT10');

    await prisma.$transaction((tx) =>
      recordCommitsAndFinishTasks(tx, {
        projectId: project.id,
        projectKey: 'FT10',
        reachedDefaultBranch: true,
        commits: [commit({ sha: 'sha-nomention-1', message: 'just tidying up' })],
      })
    );

    expect(await prisma.githubCommit.findUnique({ where: { projectId_sha: { projectId: project.id, sha: 'sha-nomention-1' } } })).toBeNull();
  });
});
